import type {
  ActivityAck,
  ClientRole,
  ClientToServerEvents,
  ServerToClientEvents,
  StudioCollaborator
} from "@annual/shared";
import type { Server, Socket } from "socket.io";
import { normalizeLogin, type DeckStore } from "../state/deckStore.js";
import type { BroadcastManager, BroadcastRoom } from "../state/broadcastManager.js";
import { digest, readSessionCookie, type TeamAccess } from "../team/access.js";

interface SocketData {
  role: ClientRole;
  deckId: string;
  speakerId?: string;
  speakerName?: string;
  audienceId?: string;
  audienceName?: string;
  stageFailsafe?: boolean;
  userLogin?: string;
  studioDeckId?: string;
  teamSessionDigest?: string;
}

const COLLABORATOR_COLORS = [
  "#F59E0B",
  "#06B6D4",
  "#10B981",
  "#8B5CF6",
  "#F43F5E",
  "#3B82F6",
  "#EC4899",
  "#14B8A6"
];

function colorForLogin(login: string): string {
  let hash = 0;
  for (let i = 0; i < login.length; i++) {
    hash = (hash * 31 + login.charCodeAt(i)) >>> 0;
  }
  return COLLABORATOR_COLORS[hash % COLLABORATOR_COLORS.length];
}

export function attachSocketGateway(
  io: Server<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>,
  deckStore: DeckStore,
  directorPin: string,
  broadcastManager: BroadcastManager,
  teamAccess?: TeamAccess
): {
  dispose: () => void;
  broadcastDeckAndSnapshot: (deckId: string) => void;
  disconnectUser: (login: string) => void;
  disconnectSession: (token: string) => void;
  disconnectViewers: (deckId: string) => void;
  revokeDeckSockets: (deckId: string) => void;
} {
  // Only announce a revision. Reading the content still requires an authorized Studio request.
  deckStore.onRevision = (deckId, version) => {
    io.to(`studio:${deckId}`).emit("studio:version", { deckId, version });
  };
  io.use((socket, next) => {
    const auth = (socket.handshake.auth ?? {}) as {
      role?: ClientRole;
      deckId?: string;
      token?: string;
      pin?: string;
      directorKey?: string;
      audienceId?: string;
      name?: string;
      login?: string;
    };

    const role: ClientRole = auth.role ?? "audience";
    if (role !== "studio" && role !== "director" && role !== "speaker" && role !== "stage" && role !== "audience") {
      return next(new Error("Неизвестная роль"));
    }
    const sessionToken = readSessionCookie(socket.handshake.headers);
    const teamUser = teamAccess?.authenticateSession(sessionToken);
    const user = teamUser?.onboarding.complete ? teamUser : null;
    const recordTeamSession = () => {
      if (!user || !sessionToken) return;
      socket.data.userLogin = user.login;
      socket.data.teamSessionDigest = digest(sessionToken);
    };

    if (role === "studio") {
      if (teamAccess && !user) return next(new Error("Войдите в рабочее пространство и пройдите вводное демо"));
      const cleanLogin = user?.login ?? normalizeLogin(typeof auth.login === "string" ? auth.login : "");
      recordTeamSession();
      if (cleanLogin.length < 2) {
        return next(new Error("Укажите логин (минимум 2 символа) для входа в студию"));
      }
      socket.data.role = "studio";
      socket.data.deckId = "";
      socket.data.userLogin = cleanLogin;
      return next();
    }

    const targetDeckId = typeof auth.deckId === "string" ? auth.deckId.trim() : "";
    if (!targetDeckId) {
      return next(new Error("Укажите презентацию для подключения к вещанию"));
    }
    const teamControls = Boolean(user && deckStore.canAccessDeck(targetDeckId, user.login));
    if (teamAccess) {
      if ((role === "director" || role === "speaker") && !teamControls) {
        return next(new Error("Нет доступа к управлению эфиром"));
      }
      if ((role === "audience" || role === "stage" && !teamControls) &&
          !broadcastManager.getRoomIfLoaded(targetDeckId)?.isLive) {
        return next(new Error("Эфир ещё не начался или уже завершён"));
      }
      if (teamControls && (role === "director" || role === "speaker" || role === "stage")) recordTeamSession();
    }
    const room = broadcastManager.getOrCreateRoom(targetDeckId);
    if (!room) {
      return next(new Error("Презентация для вещания не найдена"));
    }
    socket.data.deckId = targetDeckId;

    if (role === "director") {
      const ok = teamAccess ? teamControls : broadcastManager.isValidDirectorAuth(
        targetDeckId,
        {
          pin: auth.pin,
          directorKey: auth.directorKey,
          login: typeof auth.login === "string" ? normalizeLogin(auth.login) : undefined
        },
        directorPin
      );
      if (!ok) {
        return next(new Error("Нет доступа к пульту режиссёра (неверный PIN или ссылка)"));
      }
      socket.data.role = "director";
      return next();
    }

    if (role === "speaker") {
      const cfg = room.views.config;
      const speaker = auth.token && cfg ? cfg.speakers.find((s) => s.token === auth.token) : undefined;
      if (!speaker) {
        return next(new Error("Недействительная ссылка спикера"));
      }
      socket.data.role = "speaker";
      socket.data.speakerId = speaker.id;
      socket.data.speakerName = speaker.name;
      return next();
    }

    if (role === "stage") {
      socket.data.role = "stage";
      socket.data.stageFailsafe = teamAccess ? teamControls : Boolean(
        (auth.pin && auth.pin === directorPin) ||
          (auth.directorKey && auth.directorKey === room.directorKey)
      );
      return next();
    }

    const cleanName = (typeof auth.name === "string" ? auth.name : "").replace(/\s+/g, " ").trim().slice(0, 40);
    if (cleanName.length < 2) {
      return next(new Error("Укажите имя (минимум 2 символа) для участия"));
    }

    socket.data.role = "audience";
    const identity = typeof auth.audienceId==="string" && auth.audienceId.trim()
      ? auth.audienceId.trim().slice(0,80) : socket.id;
    // A public ranking ID is scoped to the room. The private browser identifier stays off the wire to other viewers.
    socket.data.audienceId = teamAccess ? digest(JSON.stringify([targetDeckId,identity])) : identity;
    socket.data.audienceName = cleanName;
    return next();
  });

  const SNAPSHOT_COALESCE_MS = 200;
  const coalesceTimers = new Map<string, ReturnType<typeof setTimeout>>();
  let closed = false;
  const studioRooms = new Map<string, Map<string, StudioCollaborator>>();

  const emitCollaborators = (deckId: string) => {
    const roomMap = studioRooms.get(deckId);
    const collaborators = roomMap ? Array.from(roomMap.values()) : [];
    io.to(`studio:${deckId}`).emit("studio:collaborators", { deckId, collaborators });
  };

  const leaveCurrentStudioRoom = (
    socket: Socket<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>
  ) => {
    const prevDeckId = socket.data.studioDeckId;
    if (!prevDeckId) return;
    socket.leave(`studio:${prevDeckId}`);
    socket.data.studioDeckId = undefined;
    const roomMap = studioRooms.get(prevDeckId);
    if (roomMap) {
      roomMap.delete(socket.id);
      if (roomMap.size === 0) {
        studioRooms.delete(prevDeckId);
      }
    }
    emitCollaborators(prevDeckId);
  };

  type LiveSocket = Socket<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>;
  const expiryTimers = new Map<string, ReturnType<typeof setTimeout>>();
  const snapshot = (room: BroadcastRoom) => {
    room.interactive.quiz.expireDue();
    return {...room.store.getSnapshot(), broadcastLive:room.isLive, broadcastStartedAt:room.startedAt};
  };
  type Snapshot = ReturnType<typeof snapshot>;
  function publicSnapshot(state: Snapshot) {
    const qa=state.interactive.qa.filter(question=>!question.hidden);
    return {...state, interactive:{...state.interactive,qa}};
  }
  function scheduleExpiry(room: BroadcastRoom, state: Snapshot) {
    const previous=expiryTimers.get(room.deckId);
    if(previous) clearTimeout(previous);
    expiryTimers.delete(room.deckId);
    const ends=Math.min(...Object.values(state.interactive.quizzes).flatMap(q =>
      q.phase==="open" && q.endsAt!==null ? [q.endsAt] : []));
    if(!Number.isFinite(ends)) return;
    const timer=setTimeout(()=>{
      expiryTimers.delete(room.deckId);
      if (!closed && broadcastManager.getRoomIfLoaded(room.deckId)===room) broadcastSnapshotNow(room.deckId);
    },Math.max(1,Math.min(2147483647,ends-Date.now())));
    timer.unref?.();
    expiryTimers.set(room.deckId,timer);
  }
  function emitMirrorSlide(room: BroadcastRoom, state: Snapshot) {
    const key = `live:${room.deckId}:audience`;
    if (state.phoneFollowEnabled) {
      io.to(key).emit("stage:mirrorSlide", {
        slideIndex: state.currentSlideIndex,
        stepIndex: state.currentStepIndex,
        slide: room.views.stage.slides[state.currentSlideIndex] ?? null
      });
    } else {
      io.to(key).emit("stage:mirrorSlide", {
        slideIndex: state.currentSlideIndex,
        stepIndex: state.currentStepIndex,
        slide: null
      });
    }
  }
  function emitState(room: BroadcastRoom) {
    const state=snapshot(room);
    scheduleExpiry(room,state);
    const key=`live:${room.deckId}`;
    io.to(key+":director").emit("session:snapshot",state);
    io.to(key).except(key+":director").emit("session:snapshot",publicSnapshot(state));
    if (state.phoneFollowEnabled) {
      emitMirrorSlide(room, state);
    }
  }
  const broadcastSnapshotNow = (deckId: string) => {
    if (closed) return;
    const timer = coalesceTimers.get(deckId);
    if (timer) {
      clearTimeout(timer);
      coalesceTimers.delete(deckId);
    }
    const room = broadcastManager.getOrCreateRoom(deckId);
    if (!room) return;
    emitState(room);
  };

  const scheduleBroadcastSnapshot = (deckId: string) => {
    if (closed || coalesceTimers.has(deckId)) return;
    const timer = setTimeout(() => {
      coalesceTimers.delete(deckId);
      if (closed) return;
      const room = broadcastManager.getOrCreateRoom(deckId);
      if (!room) return;
      emitState(room);
    }, SNAPSHOT_COALESCE_MS);
    timer.unref?.();
    coalesceTimers.set(deckId, timer);
  };

  const broadcastDeckAndSnapshot = (deckId: string) => {
    const room = broadcastManager.getRoomIfLoaded(deckId);
    if (!room) return;
    const { views } = room;
    const key = `live:${deckId}:`;
    io.to(key + "stage").emit("stage:originals", views.originals, views.icons);
    if (!teamAccess || room.isLive) {
      io.to(key + "audience").emit("deck:updated", views.phone);
      io.to(key + "stage").except(key + "team").emit("deck:updated", views.stage);
    }
    io.to(key + "team").emit("deck:updated", views.team);
    broadcastSnapshotNow(deckId);
  };

  const revokeDeckSockets = (deckId: string) => {
    const exists = deckStore.getDeckVersionInfo(deckId) !== null;
    for (const socket of io.sockets.sockets.values()) {
      if (socket.data.deckId !== deckId && socket.data.studioDeckId !== deckId) continue;
      const { userLogin } = socket.data;
      if (!exists || userLogin && !deckStore.canAccessDeck(deckId, userLogin)) {
        socket.disconnect(true);
      }
    }
  };

  const reject = (
    socket: Socket<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>,
    code: string,
    message: string
  ) => {
    socket.emit("error:notice", { code, message });
  };

  io.on("connection", (socket) => {
    const { role, deckId, speakerId, speakerName, stageFailsafe } = socket.data;
    socket.join(role);
    if (teamAccess) {
      const { teamSessionDigest, userLogin } = socket.data;
      if (teamSessionDigest && userLogin) {
        socket.join(`team-session:${teamSessionDigest}`);
        socket.join(`team-login:${userLogin}`);
      }
      socket.use((_packet, next) => {
        const user = teamAccess.authenticateSession(readSessionCookie(socket.handshake.headers));
        const hasValidSession = user?.onboarding.complete && user.login === userLogin;
        const hasDeckAccess = !deckId || hasValidSession && deckStore.canAccessDeck(deckId, user.login);
        if (teamSessionDigest ? !hasValidSession || !hasDeckAccess : !broadcastManager.getRoomIfLoaded(deckId)?.isLive) {
          socket.disconnect(true);
          return;
        }
        next();
      });
    }

    if (role === "studio") {
      socket.on("studio:join", ({ deckId }) => {
        const login = socket.data.userLogin || "";
        if (typeof deckId !== "string" || !deckStore.canAccessDeck(deckId, login)) {
          reject(socket, "STUDIO_FORBIDDEN", "Нет доступа к этой презентации");
          return;
        }
        leaveCurrentStudioRoom(socket);
        socket.data.studioDeckId = deckId;
        socket.join(`studio:${deckId}`);
        let roomMap = studioRooms.get(deckId);
        if (!roomMap) {
          roomMap = new Map();
          studioRooms.set(deckId, roomMap);
        }
        roomMap.set(socket.id, {
          socketId: socket.id,
          login,
          color: colorForLogin(login),
          activeSlideId: null,
          joinedAt: Date.now()
        });
        const info = deckStore.getDeckVersionInfo(deckId);
        if (info) socket.emit("studio:version", { deckId, version: info.version });
        emitCollaborators(deckId);
      });

      socket.on("studio:leave", () => {
        leaveCurrentStudioRoom(socket);
      });

      socket.on("studio:presence", ({ deckId, activeSlideId }) => {
        if (socket.data.studioDeckId !== deckId) return;
        if (activeSlideId !== null && (typeof activeSlideId !== "string" || activeSlideId.length > 256)) return;
        const roomMap = studioRooms.get(deckId);
        const entry = roomMap?.get(socket.id);
        if (entry) {
          entry.activeSlideId = activeSlideId;
          emitCollaborators(deckId);
        }
      });

      socket.on("studio:patchSlide", ({ deckId, slideId, slide }) => {
        const login = socket.data.userLogin || "";
        if (!deckStore.canAccessDeck(deckId, login)) {
          reject(socket, "STUDIO_FORBIDDEN", "Нет доступа к презентации");
          return;
        }
        const res = deckStore.patchSlide(deckId, slideId, slide, login);
        if (!res.ok) {
          reject(socket, "STUDIO_PATCH_ERROR", res.message);
          return;
        }
        if (broadcastManager.syncDeckIfLoaded(deckId)) broadcastDeckAndSnapshot(deckId);
        socket.to(`studio:${deckId}`).emit("studio:slidePatched", {
          deckId,
          slideId,
          slide: res.slide,
          byLogin: login,
          version: res.version
        });
      });

      socket.on("studio:patchProduct", ({ deckId, productId, product }) => {
        const login = socket.data.userLogin || "";
        if (!deckStore.canAccessDeck(deckId, login)) {
          reject(socket, "STUDIO_FORBIDDEN", "Нет доступа к презентации");
          return;
        }
        const res = deckStore.patchProduct(deckId, productId, product);
        if (!res.ok) {
          reject(socket, "STUDIO_PATCH_ERROR", res.message);
          return;
        }
        if (broadcastManager.syncDeckIfLoaded(deckId)) broadcastDeckAndSnapshot(deckId);
        socket.to(`studio:${deckId}`).emit("studio:productPatched", {
          deckId,
          productId,
          product: res.product,
          byLogin: login,
          version: res.version
        });
      });

      socket.on("studio:patchMeta", ({ deckId, patch }) => {
        const login = socket.data.userLogin || "";
        if (!deckStore.canAccessDeck(deckId, login)) {
          reject(socket, "STUDIO_FORBIDDEN", "Нет доступа к презентации");
          return;
        }
        const res = deckStore.patchMeta(deckId, patch);
        if (!res.ok) {
          reject(socket, "STUDIO_PATCH_ERROR", res.message);
          return;
        }
        if (broadcastManager.syncDeckIfLoaded(deckId)) broadcastDeckAndSnapshot(deckId);
        socket.to(`studio:${deckId}`).emit("studio:metaPatched", {
          deckId,
          patch,
          byLogin: login,
          version: res.version
        });
      });

      socket.on("studio:patchInteractive", ({ deckId, kind, id, config }) => {
        const login = socket.data.userLogin || "";
        if (!deckStore.canAccessDeck(deckId, login)) {
          reject(socket, "STUDIO_FORBIDDEN", "Нет доступа к презентации");
          return;
        }
        const res = deckStore.patchInteractive(deckId, kind, id, config);
        if (!res.ok) {
          reject(socket, "STUDIO_PATCH_ERROR", res.message);
          return;
        }
        const r = broadcastManager.syncDeckIfLoaded(deckId);
        if (r) broadcastDeckAndSnapshot(deckId);
        io.to(`studio:${deckId}`).emit("studio:interactivePatched", {
          deckId,
          kind,
          id,
          config,
          byLogin: login,
          version: res.version
        });
      });

      socket.on("studio:structureOp", ({ deckId, op }) => {
        const login = socket.data.userLogin || "";
        if (!deckStore.canAccessDeck(deckId, login)) {
          reject(socket, "STUDIO_FORBIDDEN", "Нет доступа к презентации");
          return;
        }
        const res = deckStore.applyStructureOp(deckId, op, login);
        if (!res.ok) {
          reject(socket, "STUDIO_OP_ERROR", res.message);
          return;
        }
        if(broadcastManager.syncDeckIfLoaded(deckId)) broadcastDeckAndSnapshot(deckId);
        io.to(`studio:${deckId}`).emit("studio:deckSynced", {
          deckId,
          deck: res.deck,
          byLogin: login,
          version: res.version
        });
      });

      socket.on("disconnect", () => {
        leaveCurrentStudioRoom(socket);
      });
      return;
    }

    const room = broadcastManager.getOrCreateRoom(deckId);
    if (!room) {
      socket.disconnect(true);
      return;
    }
    const { store, interactive } = room;

    socket.join(`live:${deckId}`);
    socket.join(`live:${deckId}:${role}`);
    socket.emit("session:access", {stageCanControl:Boolean(stageFailsafe),stageCanUnlock: !teamAccess && role==="stage",participantId:socket.data.audienceId ?? ""});
    const privileged = teamAccess
      ? Boolean(socket.data.teamSessionDigest)
      : role === "director" || role === "speaker" || (role === "stage" && Boolean(stageFailsafe));
    socket.join(`live:${deckId}:${privileged ? "team" : "viewers"}`);
    if (role === "stage") socket.emit("stage:originals", room.views.originals, room.views.icons);
    const config = privileged ? room.views.team : role === "stage" ? room.views.stage : room.views.phone;
    socket.emit("deck:updated", config);
    function participantRoom(id: string) {
      return `live:${deckId}:participant:${id}`;
    }
    function getChoices(id: string) {
      return {
        polls: interactive.poll.choicesFor(id),
        quizzes: interactive.quiz.choicesFor(id),
        pollWords: interactive.poll.wordsFor(id)
      };
    }
    function sendChoices(target: LiveSocket) {
      const id = target.data.audienceId;
      if (id) target.emit("audience:choices", getChoices(id));
    }
    function clearRound() {
      for (const socketId of io.sockets.adapter.rooms.get(`live:${deckId}:audience`) ?? []) {
        const target=io.sockets.sockets.get(socketId);
        if(target) sendChoices(target);
      }
    }
    const entered=snapshot(room);
    scheduleExpiry(room,entered);

    if (role === "speaker" && speakerId && speakerName) {
      store.registerSpeakerSocket(socket.id, speakerId, speakerName);
      broadcastSnapshotNow(deckId);
    } else if (role === "audience") {
      socket.join(participantRoom(socket.data.audienceId!));
      store.registerAudienceSocket(socket.id, socket.data.audienceId!);
      sendChoices(socket);
      socket.emit("session:snapshot", publicSnapshot({ ...entered, audienceCount: store.getAudienceCount() }));
      if (entered.phoneFollowEnabled) {
        socket.emit("stage:mirrorSlide", {
          slideIndex: entered.currentSlideIndex,
          stepIndex: entered.currentStepIndex,
          slide: room.views.stage.slides[entered.currentSlideIndex] ?? null
        });
      }
      scheduleBroadcastSnapshot(deckId);
    } else {
      socket.emit("session:snapshot", role==="director" ? entered : publicSnapshot(entered));
    }

    const assertCanControl = (): boolean => {
      if (store.canControl(role, speakerId, Boolean(stageFailsafe))) return true;
      reject(socket, "FLOOR_DENIED", "Пульт сейчас закреплён за другим выступающим или режиссёром");
      return false;
    };

    socket.on("slide:next", () => {
      if (!assertCanControl()) return;
      if (store.nextSlide()) broadcastSnapshotNow(deckId);
    });

    socket.on("slide:prev", () => {
      if (!assertCanControl()) return;
      if (store.prevSlide()) broadcastSnapshotNow(deckId);
    });

    socket.on("slide:goto", ({ slideIndex }) => {
      if (role !== "director" && !assertCanControl()) return;
      if (store.gotoSlide(slideIndex)) broadcastSnapshotNow(deckId);
    });

    socket.on("step:next", () => {
      if (!assertCanControl()) return;
      if (store.nextStep()) broadcastSnapshotNow(deckId);
    });

    socket.on("step:prev", () => {
      if (!assertCanControl()) return;
      if (store.prevStep()) broadcastSnapshotNow(deckId);
    });

    socket.on("step:goto", ({ stepIndex }) => {
      if (!assertCanControl()) return;
      if (store.gotoStep(stepIndex)) broadcastSnapshotNow(deckId);
    });

    socket.on("curtain:setOpen", ({ open }) => {
      if (role !== "director" && !(role === "stage" && stageFailsafe)) {
        reject(socket, "DIRECTOR_ONLY", "Управлять шторками может только режиссёр");
        return;
      }
      store.setCurtainOpen(Boolean(open));
      broadcastSnapshotNow(deckId);
    });

    socket.on("curtain:setEffect", ({ effect }) => {
      if (role !== "director") {
        reject(socket, "DIRECTOR_ONLY", "Менять эффект шторок может только режиссёр");
        return;
      }
      store.setCurtainEffect(effect);
      deckStore.updateCurtainForDeck(deckId, { effect }, process.env.PUBLIC_URL);
      broadcastManager.syncDeckIfLoaded(deckId);
      broadcastDeckAndSnapshot(deckId);
    });

    socket.on("floor:setMode", ({ mode }) => {
      if (role !== "director") {
        reject(socket, "DIRECTOR_ONLY", "Только режиссёр может менять режим управления");
        return;
      }
      store.setFloorMode(mode);
      broadcastSnapshotNow(deckId);
    });

    socket.on("floor:assignSpeaker", ({ speakerId: targetId }) => {
      if (role !== "director") {
        reject(socket, "DIRECTOR_ONLY", "Только режиссёр может передавать пульт");
        return;
      }
      if (!store.assignManualSpeaker(targetId)) {
        reject(socket, "INVALID_SPEAKER", "Спикер не найден");
        return;
      }
      broadcastSnapshotNow(deckId);
    });

    socket.on("poll:setPhase", ({ pollId, phase }) => {
      if (!assertCanControl()) return;
      const res = interactive.poll.setPhase(pollId, phase);
      if (!res.ok) {
        reject(socket, "POLL_ERROR", res.message);
        return;
      }
      if (phase==="open") interactive.lockOthers({kind:"poll",id:pollId});
      if (phase==="idle") clearRound();
      interactive.setActivePoll(pollId);
      broadcastSnapshotNow(deckId);
    });

    const participant=socket.data.audienceId || "";
    const viewerName=socket.data.audienceName || "";
    const replyToActivity=(result:{ok:true}|{ok:false;message:string},code:string,ack?:ActivityAck,choices=false)=>{
      if (choices && participant) {
        io.to(participantRoom(participant)).emit("audience:choices", getChoices(participant));
      }
      if(typeof ack==="function") ack(result);
      if(!result.ok) { reject(socket,code,result.message); return; }
      scheduleBroadcastSnapshot(deckId);
    };

    socket.on("poll:vote", (payload, ack) => {
      const res=interactive.poll.vote(payload?.pollId,payload?.optionIndex,participant);
      replyToActivity(res,"POLL_VOTE_ERROR",ack,true);
    });

    socket.on("poll:submitWord", (payload, ack) => {
      const res = interactive.poll.submitWord(payload?.pollId, payload?.word, participant);
      replyToActivity(res, "POLL_WORD_ERROR", ack, true);
    });

    socket.on("stage:laser", (payload) => {
      if (!assertCanControl()) return;
      const x = Math.max(0, Math.min(1, Number(payload?.x) || 0));
      const y = Math.max(0, Math.min(1, Number(payload?.y) || 0));
      const active = Boolean(payload?.active);
      io.to(`live:${deckId}:stage`)
        .to(`live:${deckId}:director`)
        .to(`live:${deckId}:speaker`)
        .emit("stage:laser", { x, y, active });
    });

    socket.on("stage:setBlackout", ({ enabled }) => {
      if (role !== "director" && !(role === "stage" && stageFailsafe)) {
        reject(socket, "DIRECTOR_ONLY", "Управлять паузой экрана может только режиссёр");
        return;
      }
      store.setBlackout(Boolean(enabled));
      broadcastSnapshotNow(deckId);
    });

    socket.on("stage:setQrOverlay", ({ open }) => {
      if (role !== "director" && !(role === "stage" && stageFailsafe)) {
        reject(socket, "DIRECTOR_ONLY", "Управлять QR-кодом может только режиссёр");
        return;
      }
      store.setQrOverlay(Boolean(open));
      broadcastSnapshotNow(deckId);
    });

    socket.on("stage:setPhoneFollow", ({ enabled }) => {
      if (role !== "director") {
        reject(socket, "DIRECTOR_ONLY", "Управлять показом слайдов на телефонах может только режиссёр");
        return;
      }
      store.setPhoneFollow(Boolean(enabled));
      const nextState = snapshot(room);
      broadcastSnapshotNow(deckId);
      if (!enabled) emitMirrorSlide(room, nextState);
    });

    socket.on("stage:videoCommand", ({ slideId, action }) => {
      if (!assertCanControl()) return;
      if (action !== "play" && action !== "pause" && action !== "restart") return;
      if (typeof slideId !== "string" || !slideId) return;
      store.setVideoCommand(slideId, action);
      broadcastSnapshotNow(deckId);
    });

    socket.on("qa:submit", (payload,ack) => {
      const res=interactive.qa.submit({
        productId: typeof payload?.productId==="string"?payload.productId:null,
        text: typeof payload?.text==="string"?payload.text:"",
        author:viewerName,
        audienceId:participant
      });
      replyToActivity(res,"QA_SUBMIT_ERROR",ack);
    });

    socket.on("qa:upvote", (payload,ack) => {
      const res=interactive.qa.toggleUpvote(typeof payload?.questionId==="string"?payload.questionId:"",participant);
      replyToActivity(res,"QA_UPVOTE_ERROR",ack);
    });

    socket.on("qa:feature", ({ questionId }) => {
      if (role !== "director") {
        reject(socket, "DIRECTOR_ONLY", "Выводить вопрос на экран может только режиссёр");
        return;
      }
      interactive.qa.setFeatured(questionId);
      broadcastSnapshotNow(deckId);
    });

    socket.on("qa:markAnswered", ({ questionId, answered }) => {
      if (role !== "director") {
        reject(socket, "DIRECTOR_ONLY", "Отметить вопрос может только режиссёр");
        return;
      }
      interactive.qa.setAnswered(questionId, answered);
      broadcastSnapshotNow(deckId);
    });

    socket.on("qa:hide", ({ questionId, hidden }) => {
      if (role !== "director") {
        reject(socket, "DIRECTOR_ONLY", "Скрыть вопрос может только режиссёр");
        return;
      }
      interactive.qa.setHidden(questionId, hidden);
      broadcastSnapshotNow(deckId);
    });

    socket.on("quiz:setPhase", ({ quizId, phase }) => {
      if (!assertCanControl()) return;
      const res = interactive.quiz.setPhase(quizId, phase);
      if (!res.ok) {
        reject(socket, "QUIZ_ERROR", res.message);
        return;
      }
      if (phase==="open") interactive.lockOthers({kind:"quiz",id:quizId});
      if (phase==="idle") clearRound();
      interactive.setActiveQuiz(quizId);
      broadcastSnapshotNow(deckId);
    });

    socket.on("quiz:answer", (payload,ack) => {
      const res = interactive.quiz.answer({
        quizId:payload?.quizId, optionIndex:payload?.optionIndex,
        audienceId:participant, name:viewerName
      });
      replyToActivity(res,"QUIZ_ANSWER_ERROR",ack,true);
    });

    socket.on("quiz:revealGroup", ({ groupId }) => {
      if (!assertCanControl()) return;
      const res = interactive.quiz.revealGroup(groupId);
      if (!res.ok) {
        reject(socket, "QUIZ_ERROR", res.message);
        return;
      }
      broadcastSnapshotNow(deckId);
    });

    socket.on("quiz:resetGroup", ({ groupId }) => {
      if (!assertCanControl()) return;
      const res = interactive.quiz.resetGroup(groupId);
      if (!res.ok) {
        reject(socket, "QUIZ_ERROR", res.message);
        return;
      }
      clearRound();
      broadcastSnapshotNow(deckId);
    });

    socket.on("reactions:toggle", ({ enabled }) => {
      if (role !== "director") {
        reject(socket, "DIRECTOR_ONLY", "Управлять реакциями может только режиссёр");
        return;
      }
      interactive.reactions.setEnabled(enabled);
      broadcastSnapshotNow(deckId);
    });

    socket.on("reactions:send", ({ emoji }) => {
      const burst = interactive.reactions.tryCreateBurst(socket.id, emoji);
      if (!burst) return;
      io.to(`live:${deckId}:stage`)
        .to(`live:${deckId}:director`)
        .to(`live:${deckId}:speaker`)
        .emit("reaction:burst", burst);
    });

    socket.on("disconnect", () => {
      interactive.reactions.clearSocket(socket.id);
      if (closed) return;
      if (store.unregisterSocket(socket.id)) {
        if (role === "audience") {
          scheduleBroadcastSnapshot(deckId);
        } else {
          broadcastSnapshotNow(deckId);
        }
      }
    });
  });

  return {
    broadcastDeckAndSnapshot,
    disconnectUser: (login) => io.in(`team-login:${login}`).disconnectSockets(true),
    disconnectSession: (token) => io.in(`team-session:${digest(token)}`).disconnectSockets(true),
    disconnectViewers: (deckId) => io.in(`live:${deckId}:viewers`).disconnectSockets(true),
    revokeDeckSockets,
    dispose: () => {
      deckStore.onRevision = undefined;
      closed = true;
      for (const t of coalesceTimers.values()) {
        clearTimeout(t);
      }
      coalesceTimers.clear();
      for (const timer of expiryTimers.values()) clearTimeout(timer);
      expiryTimers.clear();
    }
  };
}

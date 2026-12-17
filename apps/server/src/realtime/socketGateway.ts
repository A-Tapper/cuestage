import type {
  ClientRole,
  ClientToServerEvents,
  ServerToClientEvents,
  StudioCollaborator
} from "@annual/shared";
import type { Server, Socket } from "socket.io";
import { normalizeLogin, type DeckStore } from "../state/deckStore.js";
import type { BroadcastManager } from "../state/broadcastManager.js";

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
  broadcastManager: BroadcastManager
): {
  dispose: () => void;
  broadcastDeckAndSnapshot: (deckId: string) => void;
} {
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

    if (role === "studio") {
      const cleanLogin = normalizeLogin(auth.login || "");
      if (cleanLogin.length < 2) {
        return next(new Error("Укажите логин (минимум 2 символа) для входа в студию"));
      }
      socket.data.role = "studio";
      socket.data.deckId = "";
      socket.data.userLogin = cleanLogin;
      return next();
    }

    const targetDeckId = (auth.deckId || "").trim() || deckStore.getActiveDeckId();
    const room = broadcastManager.getOrCreateRoom(targetDeckId);
    if (!room) {
      return next(new Error("Презентация для вещания не найдена"));
    }
    socket.data.deckId = targetDeckId;

    if (role === "director") {
      const ok = broadcastManager.isValidDirectorAuth(
        targetDeckId,
        {
          pin: auth.pin,
          directorKey: auth.directorKey,
          login: auth.login ? normalizeLogin(auth.login) : undefined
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
      const cfg = deckStore.getRawConfigById(targetDeckId);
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
      socket.data.stageFailsafe = Boolean(
        (auth.pin && auth.pin === directorPin) ||
          (auth.directorKey && auth.directorKey === room.directorKey)
      );
      return next();
    }

    const cleanName = (auth.name || "").replace(/\s+/g, " ").trim().slice(0, 40);
    if (cleanName.length < 2) {
      return next(new Error("Укажите имя (минимум 2 символа) для участия"));
    }

    socket.data.role = "audience";
    socket.data.audienceId = auth.audienceId;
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

  const broadcastSnapshotNow = (deckId: string) => {
    if (closed) return;
    const timer = coalesceTimers.get(deckId);
    if (timer) {
      clearTimeout(timer);
      coalesceTimers.delete(deckId);
    }
    const room = broadcastManager.getOrCreateRoom(deckId);
    if (!room) return;
    io.to(`live:${deckId}`).emit("session:snapshot", room.store.getSnapshot());
  };

  const scheduleBroadcastSnapshot = (deckId: string) => {
    if (closed || coalesceTimers.has(deckId)) return;
    const timer = setTimeout(() => {
      coalesceTimers.delete(deckId);
      if (closed) return;
      const room = broadcastManager.getOrCreateRoom(deckId);
      if (!room) return;
      io.to(`live:${deckId}`).emit("session:snapshot", room.store.getSnapshot());
    }, SNAPSHOT_COALESCE_MS);
    timer.unref?.();
    coalesceTimers.set(deckId, timer);
  };

  const broadcastDeckAndSnapshot = (deckId: string) => {
    const pub = deckStore.getPublicConfigById(deckId, process.env.PUBLIC_URL);
    if (pub) {
      io.to(`live:${deckId}`).emit("deck:updated", pub);
    }
    broadcastSnapshotNow(deckId);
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

    if (role === "studio") {
      socket.on("studio:join", ({ deckId }) => {
        const login = socket.data.userLogin || "";
        if (!deckStore.canAccessDeck(deckId, login)) {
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
        emitCollaborators(deckId);
      });

      socket.on("studio:leave", () => {
        leaveCurrentStudioRoom(socket);
      });

      socket.on("studio:presence", ({ deckId, activeSlideId }) => {
        if (socket.data.studioDeckId !== deckId) return;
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
        const res = deckStore.patchSlide(deckId, slideId, slide);
        if (!res.ok) {
          reject(socket, "STUDIO_PATCH_ERROR", res.message);
          return;
        }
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
        if (deckId === deckStore.getActiveDeckId()) {
          const r = broadcastManager.syncDeckIfLoaded(deckId);
          if (r) broadcastSnapshotNow(deckId);
        } else {
          broadcastManager.syncDeckIfLoaded(deckId);
        }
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
        const res = deckStore.applyStructureOp(deckId, op);
        if (!res.ok) {
          reject(socket, "STUDIO_OP_ERROR", res.message);
          return;
        }
        broadcastManager.syncDeckIfLoaded(deckId);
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

    if (role === "speaker" && speakerId && speakerName) {
      store.registerSpeakerSocket(socket.id, speakerId, speakerName);
      broadcastSnapshotNow(deckId);
    } else if (role === "audience") {
      store.registerAudienceSocket(socket.id);
      socket.emit("session:snapshot", store.getSnapshot());
      scheduleBroadcastSnapshot(deckId);
    } else {
      socket.emit("session:snapshot", store.getSnapshot());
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
      const updated = deckStore.updateCurtainForDeck(deckId, { effect }, process.env.PUBLIC_URL);
      if (updated) {
        io.to(`live:${deckId}`).emit("deck:updated", updated);
      }
      broadcastSnapshotNow(deckId);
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
      interactive.setActivePoll(pollId);
      broadcastSnapshotNow(deckId);
    });

    socket.on("poll:vote", ({ pollId, optionIndex, audienceId }) => {
      const res = interactive.poll.vote(pollId, optionIndex, audienceId);
      if (!res.ok) {
        reject(socket, "POLL_VOTE_ERROR", res.message);
        return;
      }
      scheduleBroadcastSnapshot(deckId);
    });

    socket.on("qa:submit", (payload) => {
      const res = interactive.qa.submit({
        ...payload,
        author: payload.author?.trim() || socket.data.audienceName || ""
      });
      if (!res.ok) {
        reject(socket, "QA_SUBMIT_ERROR", res.message);
        return;
      }
      scheduleBroadcastSnapshot(deckId);
    });

    socket.on("qa:upvote", ({ questionId, audienceId }) => {
      const res = interactive.qa.toggleUpvote(questionId, audienceId);
      if (!res.ok) {
        reject(socket, "QA_UPVOTE_ERROR", res.message);
        return;
      }
      scheduleBroadcastSnapshot(deckId);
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
      interactive.setActiveQuiz(quizId);
      broadcastSnapshotNow(deckId);
    });

    socket.on("quiz:answer", (payload) => {
      const res = interactive.quiz.answer({
        ...payload,
        name: payload.name?.trim() || socket.data.audienceName || ""
      });
      if (!res.ok) {
        reject(socket, "QUIZ_ANSWER_ERROR", res.message);
        return;
      }
      scheduleBroadcastSnapshot(deckId);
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
    dispose: () => {
      closed = true;
      for (const t of coalesceTimers.values()) {
        clearTimeout(t);
      }
      coalesceTimers.clear();
    }
  };
}

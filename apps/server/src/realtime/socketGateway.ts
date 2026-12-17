import type {
  ClientRole,
  ClientToServerEvents,
  ServerToClientEvents,
  StudioCollaborator
} from "@annual/shared";
import type { Server, Socket } from "socket.io";
import type { InteractiveEngine } from "../interactive/engine.js";
import { normalizeLogin, type DeckStore } from "../state/deckStore.js";
import type { LiveSessionStore } from "../state/liveSessionStore.js";

interface SocketData {
  role: ClientRole;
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
  store: LiveSessionStore,
  interactive: InteractiveEngine
): () => void {
  io.use((socket, next) => {
    const auth = (socket.handshake.auth ?? {}) as {
      role?: ClientRole;
      token?: string;
      pin?: string;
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
      socket.data.userLogin = cleanLogin;
      return next();
    }

    if (role === "director") {
      if (auth.pin !== directorPin) {
        return next(new Error("Неверный PIN-код режиссёра"));
      }
      socket.data.role = "director";
      return next();
    }

    if (role === "speaker") {
      const speaker = auth.token
        ? deckStore.getConfig().speakers.find((s) => s.token === auth.token)
        : undefined;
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
      socket.data.stageFailsafe = Boolean(auth.pin && auth.pin === directorPin);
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
  let coalesceTimer: ReturnType<typeof setTimeout> | null = null;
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

  const broadcastSnapshotNow = () => {
    if (closed) return;
    if (coalesceTimer) {
      clearTimeout(coalesceTimer);
      coalesceTimer = null;
    }
    io.emit("session:snapshot", store.getSnapshot());
  };

  const scheduleBroadcastSnapshot = () => {
    if (closed || coalesceTimer) return;
    coalesceTimer = setTimeout(() => {
      coalesceTimer = null;
      if (closed) return;
      io.emit("session:snapshot", store.getSnapshot());
    }, SNAPSHOT_COALESCE_MS);
    coalesceTimer.unref?.();
  };

  const reject = (
    socket: Socket<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>,
    code: string,
    message: string
  ) => {
    socket.emit("error:notice", { code, message });
  };

  io.on("connection", (socket) => {
    const { role, speakerId, speakerName, stageFailsafe } = socket.data;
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
          interactive.syncConfig(deckStore.getConfig());
        }
        socket.to(`studio:${deckId}`).emit("studio:interactivePatched", {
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
        if (deckId === deckStore.getActiveDeckId()) {
          interactive.syncConfig(deckStore.getConfig());
          store.clampCurrentSlide();
        }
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

    if (role === "speaker" && speakerId && speakerName) {
      store.registerSpeakerSocket(socket.id, speakerId, speakerName);
      broadcastSnapshotNow();
    } else if (role === "audience") {
      store.registerAudienceSocket(socket.id);
      socket.emit("session:snapshot", store.getSnapshot());
      scheduleBroadcastSnapshot();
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
      if (store.nextSlide()) broadcastSnapshotNow();
    });

    socket.on("slide:prev", () => {
      if (!assertCanControl()) return;
      if (store.prevSlide()) broadcastSnapshotNow();
    });

    socket.on("slide:goto", ({ slideIndex }) => {
      if (role !== "director" && !assertCanControl()) return;
      if (store.gotoSlide(slideIndex)) broadcastSnapshotNow();
    });

    socket.on("step:next", () => {
      if (!assertCanControl()) return;
      if (store.nextStep()) broadcastSnapshotNow();
    });

    socket.on("step:prev", () => {
      if (!assertCanControl()) return;
      if (store.prevStep()) broadcastSnapshotNow();
    });

    socket.on("step:goto", ({ stepIndex }) => {
      if (!assertCanControl()) return;
      if (store.gotoStep(stepIndex)) broadcastSnapshotNow();
    });

    socket.on("curtain:setOpen", ({ open }) => {
      if (role !== "director" && !(role === "stage" && stageFailsafe)) {
        reject(socket, "DIRECTOR_ONLY", "Управлять шторками может только режиссёр");
        return;
      }
      store.setCurtainOpen(Boolean(open));
      broadcastSnapshotNow();
    });

    socket.on("curtain:setEffect", ({ effect }) => {
      if (role !== "director") {
        reject(socket, "DIRECTOR_ONLY", "Менять эффект шторок может только режиссёр");
        return;
      }
      store.setCurtainEffect(effect);
      deckStore.updateCurtain({ effect });
      io.emit("deck:updated", deckStore.getPublicConfig());
      broadcastSnapshotNow();
    });

    socket.on("floor:setMode", ({ mode }) => {
      if (role !== "director") {
        reject(socket, "DIRECTOR_ONLY", "Только режиссёр может менять режим управления");
        return;
      }
      store.setFloorMode(mode);
      broadcastSnapshotNow();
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
      broadcastSnapshotNow();
    });

    socket.on("poll:setPhase", ({ pollId, phase }) => {
      if (!assertCanControl()) return;
      const res = interactive.poll.setPhase(pollId, phase);
      if (!res.ok) {
        reject(socket, "POLL_ERROR", res.message);
        return;
      }
      interactive.setActivePoll(pollId);
      broadcastSnapshotNow();
    });

    socket.on("poll:vote", ({ pollId, optionIndex, audienceId }) => {
      const res = interactive.poll.vote(pollId, optionIndex, audienceId);
      if (!res.ok) {
        reject(socket, "POLL_VOTE_ERROR", res.message);
        return;
      }
      scheduleBroadcastSnapshot();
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
      scheduleBroadcastSnapshot();
    });

    socket.on("qa:upvote", ({ questionId, audienceId }) => {
      const res = interactive.qa.toggleUpvote(questionId, audienceId);
      if (!res.ok) {
        reject(socket, "QA_UPVOTE_ERROR", res.message);
        return;
      }
      scheduleBroadcastSnapshot();
    });

    socket.on("qa:feature", ({ questionId }) => {
      if (role !== "director") {
        reject(socket, "DIRECTOR_ONLY", "Выводить вопрос на экран может только режиссёр");
        return;
      }
      interactive.qa.setFeatured(questionId);
      broadcastSnapshotNow();
    });

    socket.on("qa:markAnswered", ({ questionId, answered }) => {
      if (role !== "director") {
        reject(socket, "DIRECTOR_ONLY", "Отметить вопрос может только режиссёр");
        return;
      }
      interactive.qa.setAnswered(questionId, answered);
      broadcastSnapshotNow();
    });

    socket.on("qa:hide", ({ questionId, hidden }) => {
      if (role !== "director") {
        reject(socket, "DIRECTOR_ONLY", "Скрыть вопрос может только режиссёр");
        return;
      }
      interactive.qa.setHidden(questionId, hidden);
      broadcastSnapshotNow();
    });

    socket.on("quiz:setPhase", ({ quizId, phase }) => {
      if (!assertCanControl()) return;
      const res = interactive.quiz.setPhase(quizId, phase);
      if (!res.ok) {
        reject(socket, "QUIZ_ERROR", res.message);
        return;
      }
      interactive.setActiveQuiz(quizId);
      broadcastSnapshotNow();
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
      scheduleBroadcastSnapshot();
    });

    socket.on("reactions:toggle", ({ enabled }) => {
      if (role !== "director") {
        reject(socket, "DIRECTOR_ONLY", "Управлять реакциями может только режиссёр");
        return;
      }
      interactive.reactions.setEnabled(enabled);
      broadcastSnapshotNow();
    });

    socket.on("reactions:send", ({ emoji }) => {
      const burst = interactive.reactions.tryCreateBurst(socket.id, emoji);
      if (!burst) return;
      io.to("stage").to("director").to("speaker").emit("reaction:burst", burst);
    });

    socket.on("disconnect", () => {
      interactive.reactions.clearSocket(socket.id);
      if (closed) return;
      if (store.unregisterSocket(socket.id)) {
        if (role === "audience") {
          scheduleBroadcastSnapshot();
        } else {
          broadcastSnapshotNow();
        }
      }
    });
  });

  return () => {
    closed = true;
    if (coalesceTimer) {
      clearTimeout(coalesceTimer);
      coalesceTimer = null;
    }
  };
}

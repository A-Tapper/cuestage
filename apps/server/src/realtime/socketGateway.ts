import { QA_PAGE_SIZE, SOUND_IDS } from "@annual/shared";
import { recordAction, recordPresence, recordScreen } from "../analytics/show.js";
import { isDeepStrictEqual } from "node:util";
import type {
  ActivityAck,
  ClientRole,
  ClientToServerEvents,
  PreloadProgress,
  ScreenProgress,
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
  qaPage?: number;
  stageFailsafe?: boolean;
  userLogin?: string;
  studioDeckId?: string;
  teamSessionDigest?: string;
  preload?: PreloadProgress;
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

// A phone sends a packet per tap, about 15 a second at the fastest. A projector's preparation reports come in bursts,
// and the last one must arrive. One packet costs about 30 microseconds.
const VIEWER_PACKETS_PER_SECOND = 50;
const VIEWER_FLOOD_PER_SECOND = 200;

// Nothing above a timer or a Socket.IO hook catches errors: a failed SQLite call there would exit the process.
function guarded(label: string, run: () => void, failed?: () => void): void {
  try {
    run();
  } catch (error) {
    console.error(`${label} failed`, error);
    failed?.();
  }
}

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
  broadcastDeckAndSnapshot: (deckId: string, coalesce?: boolean) => void;
  broadcastParticipationReset: (deckId: string) => void;
  disconnectUser: (login: string) => void;
  disconnectSession: (token: string) => void;
  disconnectViewers: (deckId: string) => void;
  revokeDeckSockets: (deckId: string) => void;
} {
  type LiveSocket = Socket<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>;
  // Only announce a revision. Reading the content still requires an authorized Studio request.
  deckStore.onRevision = (deckId, version) => {
    io.to(`studio:${deckId}`).emit("studio:version", { deckId, version });
  };
  const authorize = (socket: LiveSocket, next: (err?: Error) => void) => {
    const auth = (socket.handshake.auth ?? {}) as {
      role?: ClientRole;
      deckId?: string;
      token?: string;
      pin?: string;
      directorKey?: string;
      audienceId?: string;
      qaPaging?: boolean;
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
    if (auth.qaPaging === true) socket.data.qaPage = -1;
    const identity = typeof auth.audienceId==="string" && auth.audienceId.trim()
      ? auth.audienceId.trim().slice(0,80) : socket.id;
    // A public ranking ID is scoped to the room. The private browser identifier stays off the wire to other viewers.
    socket.data.audienceId = teamAccess ? digest(JSON.stringify([targetDeckId,identity])) : identity;
    socket.data.audienceName = cleanName;
    return next();
  };
  io.use((socket, next) => guarded("Socket authorization", () => authorize(socket, next),
    () => next(new Error("Ошибка подключения к серверу"))));

  const SNAPSHOT_COALESCE_MS = 200;
  const coalesceTimers = new Map<string, ReturnType<typeof setTimeout>>();
  let closed = false;
  const studioRooms = new Map<string, Map<string, StudioCollaborator>>();

  // Use live membership, not a second registry: revocation, disconnects and reconnects
  // remove the old screen automatically. Never include these reports in public snapshots.
  const pendingScreens = new Map<string, ReturnType<typeof setTimeout>>();
  function screens(deckId: string): ScreenProgress[] {
    const ids = io.sockets.adapter.rooms.get(`live:${deckId}:stage`) ?? [];
    return Array.from(ids, id => ({ id, progress: io.sockets.sockets.get(id)?.data.preload ?? null }));
  }
  function scheduleScreens(deckId: string) {
    const directors = `live:${deckId}:director`;
    if (closed || pendingScreens.has(deckId) || !io.sockets.adapter.rooms.has(directors)) return;
    const timer = setTimeout(() => {
      pendingScreens.delete(deckId);
      io.to(directors).emit("preload:screens", screens(deckId));
    }, SNAPSHOT_COALESCE_MS);
    timer.unref?.();
    pendingScreens.set(deckId, timer);
  }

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

  const expiryTimers = new Map<string, ReturnType<typeof setTimeout>>();
  const snapshot = (room: BroadcastRoom) => {
    room.interactive.quiz.expireDue();
    return {...room.store.getSnapshot(), broadcastLive:room.isLive, broadcastStartedAt:room.startedAt};
  };
  type Snapshot = ReturnType<typeof snapshot>;
  const recentQaTotals = new WeakMap<BroadcastRoom, number>();
  const recentEntries = new WeakMap<BroadcastRoom, { at:number; state:Snapshot }>();
  function publicSnapshot(state: Snapshot) {
    const qa=state.interactive.qa.filter(question=>!question.hidden);
    return {...state, interactive:{...state.interactive,qa}};
  }
  // Phones subscribe to one page only while the Q&A tab is visible.
  // Group the sockets so Socket.IO serializes each requested page once.
  function phoneSnapshot(state: Snapshot, requested: number) {
    const { interactive } = state;
    const qaTotal = interactive.qa.length;
    const qaPage = Math.min(requested, Math.max(0, Math.ceil(qaTotal / QA_PAGE_SIZE) - 1));
    const qa = qaPage < 0 ? [] : interactive.qa.slice(qaPage * QA_PAGE_SIZE, (qaPage + 1) * QA_PAGE_SIZE);
    // A phone shows words only for the poll on screen, and only inside the mirrored slide.
    const polls = Object.fromEntries(Object.entries(interactive.polls).map(([id, { words, ...poll }]) =>
      [id, words && id === interactive.activePollId ? { ...poll, words } : poll]));
    return { ...state, interactive: { ...interactive, polls, qaTotal, qaPage, qa } };
  }
  const mirrors = new WeakMap<BroadcastRoom, { slide: unknown; step: number; index: number }>();
  function scheduleExpiry(room: BroadcastRoom, state: Snapshot) {
    const previous=expiryTimers.get(room.deckId);
    if(previous) clearTimeout(previous);
    expiryTimers.delete(room.deckId);
    const ends=Math.min(...Object.values(state.interactive.quizzes).flatMap(q =>
      q.phase==="open" && q.endsAt!==null ? [q.endsAt] : []));
    if(!Number.isFinite(ends)) return;
    const timer=setTimeout(()=>{
      expiryTimers.delete(room.deckId);
      if (!closed && broadcastManager.getRoomIfLoaded(room.deckId)===room) {
        guarded("Round expiry", () => broadcastSnapshotNow(room.deckId));
      }
    },Math.max(1,Math.min(2147483647,ends-Date.now())));
    timer.unref?.();
    expiryTimers.set(room.deckId,timer);
  }
  function emitMirrorSlide(room: BroadcastRoom, state: Snapshot) {
    const key = `live:${room.deckId}:audience`;
    if (state.phoneFollowEnabled) {
      const current = room.views.stage.slides[state.currentSlideIndex];
      const sent = mirrors.get(room);
      if (sent && sent.slide === current && sent.step === state.currentStepIndex && sent.index === state.currentSlideIndex) return;
      mirrors.set(room, { slide: current, step: state.currentStepIndex, index: state.currentSlideIndex });
      io.to(key).emit("stage:mirrorSlide", {
        slideIndex: state.currentSlideIndex,
        stepIndex: state.currentStepIndex,
        slide: room.views.stage.slides[state.currentSlideIndex] ?? null
      });
    } else {
      mirrors.delete(room);
      io.to(key).emit("stage:mirrorSlide", {
        slideIndex: state.currentSlideIndex,
        stepIndex: state.currentStepIndex,
        slide: null
      });
    }
  }
  // Include viewers already connected before the show started. Keep the roster
  // out of snapshots and never send it to phones.
  const pendingNames = new WeakSet<BroadcastRoom>();
  const usesNames = (scene?:string) => scene === 'thanks' || scene === 'stars' || scene === 'credits';
  function winterNames({deckId,store}: BroadcastRoom) {
    const names = store.thanksNames;
    for (const id of io.sockets.adapter.rooms.get(`live:${deckId}:audience`) ?? []) {
      const data = io.sockets.sockets.get(id)?.data;
      if (data?.audienceId && data.audienceName && !names.has(data.audienceId)) names.set(data.audienceId, data.audienceName);
    }
    return { names: Array.from(names.values()) };
  }
  function winterScreens(deckId: string) {
    return io.to(`live:${deckId}:director`).to(`live:${deckId}:stage`);
  }
  function emitState(room: BroadcastRoom) {
    const state=snapshot(room);
    recordScreen(room, state);
    recentEntries.set(room, { at: Date.now(), state });
    scheduleExpiry(room,state);
    const key=`live:${room.deckId}`;
    io.to(key+":director").emit("session:snapshot",state);
    const visible = publicSnapshot(state);
    recentQaTotals.set(room, visible.interactive.qa.length);
    io.to(key).except([key+":director", key+":paged"]).emit("session:snapshot",visible);
    if (pendingNames.delete(room) && room.isLive && usesNames(state.winter?.scene)) {
      winterScreens(room.deckId).emit("winter:names", winterNames(room));
    }
    const pages = new Set<number>();
    for (const id of io.sockets.adapter.rooms.get(key + ":paged") ?? []) {
      const page = io.sockets.sockets.get(id)?.data.qaPage;
      if (page !== undefined) pages.add(page);
    }
    for (const page of pages) io.to(key + ":qa:" + page).emit("session:snapshot", phoneSnapshot(visible, page));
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
      guarded("Snapshot broadcast", () => broadcastSnapshotNow(deckId));
    }, SNAPSHOT_COALESCE_MS);
    timer.unref?.();
    coalesceTimers.set(deckId, timer);
  };

  const pendingDecks = new Map<string, ReturnType<typeof setTimeout>>();
  const lastViews = new WeakMap<BroadcastRoom, BroadcastRoom["views"]>();
  const broadcastDeckAndSnapshot = (deckId: string, coalesce = false) => {
    const room = broadcastManager.getRoomIfLoaded(deckId);
    if (!room) return;
    const timer = pendingDecks.get(deckId);
    if (coalesce) {
      if (!timer) {
        const scheduled = setTimeout(() => {
          pendingDecks.delete(deckId);
          if (!closed && broadcastManager.getRoomIfLoaded(deckId) === room) {
            guarded("Deck broadcast", () => broadcastDeckAndSnapshot(deckId));
          }
        }, SNAPSHOT_COALESCE_MS);
        scheduled.unref?.();
        pendingDecks.set(deckId, scheduled);
      }
      return;
    }
    if (timer) {clearTimeout(timer); pendingDecks.delete(deckId);}
    const { views } = room;
    const previous = lastViews.get(room);
    lastViews.set(room, views);
    const key = `live:${deckId}:`;
    io.to(key + "stage").emit("stage:originals", views.originals, views.icons);
    if (!teamAccess || room.isLive) {
      if (!isDeepStrictEqual(previous?.phone, views.phone)) io.to(key + "audience").emit("deck:updated", views.phone);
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

  const accept = (socket: LiveSocket) => {
    // Socket.IO does not catch listener errors: one malformed packet would exit the process and drop every show.
    const on = socket.on.bind(socket) as (event: string, listener: (...args: unknown[]) => void) => typeof socket;
    socket.on = ((event: string, listener: (...args: unknown[]) => void) => on(event, (...args) => {
      try {
        listener(...args);
      } catch (error) {
        console.error(`Socket event ${event} failed`, error);
        reject(socket, "EVENT_ERROR", "Не удалось выполнить действие. Обновите страницу и повторите.");
      }
    })) as typeof socket.on;
    const { role, deckId, speakerId, speakerName, stageFailsafe } = socket.data;
    socket.join(role);
    if (teamAccess ? !socket.data.teamSessionDigest : role === "audience" || role === "stage" && !stageFailsafe) {
      let since = 0;
      let packets = 0;
      socket.use((_packet, next) => {
        const now = Date.now();
        if (now - since >= 1000) { since = now; packets = 0; }
        packets++;
        if (packets > VIEWER_FLOOD_PER_SECOND) socket.disconnect(true);
        else if (packets <= VIEWER_PACKETS_PER_SECOND) next();
      });
    }
    if (teamAccess) {
      const { teamSessionDigest, userLogin } = socket.data;
      if (teamSessionDigest && userLogin) {
        socket.join(`team-session:${teamSessionDigest}`);
        socket.join(`team-login:${userLogin}`);
      }
      socket.use((_packet, next) => guarded("Socket access check", () => {
        if (!teamSessionDigest) {
          if (!broadcastManager.getRoomIfLoaded(deckId)?.isLive) return void socket.disconnect(true);
          return next();
        }
        const user = teamAccess.authenticateSession(readSessionCookie(socket.handshake.headers));
        const hasValidSession = user?.onboarding.complete && user.login === userLogin;
        const hasDeckAccess = !deckId || hasValidSession && deckStore.canAccessDeck(deckId, user.login);
        if (!hasValidSession || !hasDeckAccess) {
          socket.disconnect(true);
          return;
        }
        next();
      }));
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
    // First, so a failure further down still clears this socket from the counters.
    socket.on("disconnect", () => {
      interactive.reactions.clearSocket(socket.id);
      if (closed) return;
      if (role === "audience") recordPresence(room, socket.id, null);
      if (store.unregisterSocket(socket.id)) {
        if (role === "audience") {
          scheduleBroadcastSnapshot(deckId);
        } else {
          broadcastSnapshotNow(deckId);
        }
      }
    });

    socket.join(`live:${deckId}`);
    socket.join(`live:${deckId}:${role}`);
    if (role === "stage") {
      scheduleScreens(deckId);
      socket.on("preload:progress", report => {
        if (!report) return;
        const { total, loaded, failed } = report;
        if (![total, loaded, failed].every(n => Number.isSafeInteger(n) && n >= 0) || loaded + failed > total) return;
        socket.data.preload = { total, loaded, failed };
        scheduleScreens(deckId);
      });
      socket.on("disconnect", () => scheduleScreens(deckId));
    } else if (role === "director") {
      const sendScreens = () => socket.emit("preload:screens", screens(deckId));
      sendScreens();
      socket.on("preload:check", sendScreens);
      socket.on("preload:retry", () => io.to(`live:${deckId}:stage`).emit("preload:retry"));
    }
    // Audio is opt-in per projector. Commands are never stored in snapshots
    // or replayed when a screen reconnects. Directors receive UI feedback only.
    const outputs = `live:${deckId}:sound`;
    const directors = `live:${deckId}:director`;
    const outputCount = () => io.sockets.adapter.rooms.get(outputs)?.size ?? 0;
    if (role === "stage") {
      let enabled = false;
      socket.on("sound:ready", ready => {
        if (typeof ready !== "boolean" || ready === enabled) return;
        enabled = ready;
        if (ready) socket.join(outputs);
        else socket.leave(outputs);
        io.to(directors).emit("sound:outputs", outputCount());
      });
      socket.on("disconnect", () => {
        if (enabled && !closed) io.to(directors).emit("sound:outputs", outputCount());
      });
    } else if (role === "director") {
      socket.on("sound:check", () => socket.emit("sound:outputs", outputCount()));
      socket.on("sound:command", command => {
        if (!outputCount()) return;
        const recipients = io.to(outputs).to(directors);
        if (command?.action === "stop") return recipients.emit("sound:command", {action:"stop"});
        if (command?.action !== "play" && command?.action !== "volume") return;
        const {volume} = command;
        if (!Number.isFinite(volume) || volume < 0 || volume > 1) return;
        // The sender already moved its slider. Echoing older values while it
        // is being dragged makes the control jump on high-latency links.
        if (command.action === "volume") socket.to(outputs).to(directors).emit("sound:command", {action:"volume",volume});
        else if (SOUND_IDS.includes(command.id)) recipients.emit("sound:command", {action:"play",id:command.id,volume});
      });
    }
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
        quizRanks: interactive.quiz.ranksFor(id),
        qaVotes: interactive.qa.votesFor(id),
        pollWords: interactive.poll.wordsFor(id)
      };
    }
    function sendChoices(target: LiveSocket) {
      const id = target.data.audienceId;
      if (id) target.emit("audience:choices", getChoices(id));
    }
    function sendAllChoices() {
      for (const socketId of io.sockets.adapter.rooms.get(`live:${deckId}:audience`) ?? []) {
        const target=io.sockets.sockets.get(socketId);
        if(target) sendChoices(target);
      }
    }
    // Reuse a short-lived snapshot during a surge of phone connections. The
    // participant's own choices and fresh audience count are always sent below.
    const cached = recentEntries.get(room);
    const reuse = role === "audience" && cached && Date.now() - cached.at < 80;
    const entered = reuse ? cached.state : snapshot(room);
    if (!reuse) {
      recentEntries.set(room, { at: Date.now(), state:entered });
      recentQaTotals.set(room, entered.interactive.qa.filter(q=>!q.hidden).length);
      scheduleExpiry(room,entered);
    }

    if (role === "speaker" && speakerId && speakerName) {
      store.registerSpeakerSocket(socket.id, speakerId, speakerName);
      broadcastSnapshotNow(deckId);
    } else if (role === "audience") {
      socket.join(participantRoom(socket.data.audienceId!));
      store.registerAudienceSocket(socket.id, socket.data.audienceId!);
      if (room.isLive && socket.data.audienceName && store.thanksNames.get(socket.data.audienceId!) !== socket.data.audienceName) {
        store.thanksNames.set(socket.data.audienceId!, socket.data.audienceName);
        pendingNames.add(room);
      }
      recordPresence(room, socket.id, socket.data.audienceId!);
      sendChoices(socket);
      const visible = publicSnapshot({ ...entered, audienceCount: store.getAudienceCount() });
      if (socket.data.qaPage !== undefined) {
        socket.join([`live:${deckId}:paged`, `live:${deckId}:qa:-1`]);
        socket.emit("session:snapshot", phoneSnapshot(visible, socket.data.qaPage));
      } else socket.emit("session:snapshot", visible);
      const lit = store.litRound(socket.data.audienceId!);
      if (lit !== undefined) socket.emit("winter:lit", { round: lit });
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
      if ((role === "director" || role === "stage") && room.isLive && usesNames(entered.winter?.scene)) {
        socket.emit("winter:names", winterNames(room));
      }
    }

    const assertCanControl = (): boolean => {
      if (store.canControl(role, speakerId, Boolean(stageFailsafe))) return true;
      reject(socket, "FLOOR_DENIED", "Пульт сейчас закреплён за другим выступающим или режиссёром");
      return false;
    };

    function leaveQuestions(emit = true) {
      if (!interactive.qa.screenOpen) return false;
      interactive.qa.screenOpen = false;
      interactive.qa.setFeatured(null);
      if (emit) broadcastSnapshotNow(deckId);
      return true;
    }
    socket.on("slide:goto", ({ slideIndex }) => {
      if (role !== "director" && !assertCanControl()) return;
      const closed = leaveQuestions(false);
      if (store.gotoSlide(slideIndex) || closed) broadcastSnapshotNow(deckId);
    });

    socket.on("step:next", () => {
      if (!assertCanControl()) return;
      if (leaveQuestions()) return;
      if (store.nextStep()) broadcastSnapshotNow(deckId);
    });

    socket.on("step:prev", () => {
      if (!assertCanControl()) return;
      if (leaveQuestions()) return;
      if (store.prevStep()) broadcastSnapshotNow(deckId);
    });

    socket.on("curtain:setOpen", ({ open }) => {
      if (role !== "director" && !(role === "stage" && stageFailsafe)) {
        reject(socket, "DIRECTOR_ONLY", "Управлять шторками может только режиссёр");
        return;
      }
      if (!open) leaveQuestions(false);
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
      if (phase==="open") {
        store.dismissWinter();
        interactive.lockOthers({kind:"poll",id:pollId});
      }
      if (phase==="idle") sendAllChoices();
      interactive.setActivePoll(pollId);
      broadcastSnapshotNow(deckId);
    });

    const participant=socket.data.audienceId || "";
    socket.on("winter:set", payload => {
      if (role !== "director" || !room.isLive || !payload || typeof payload !== "object") return;
      const { scene, snow, reset } = payload;
      if ((scene !== undefined && !["off", "gift", "thanks", "tree", "celebrate", "stars", "credits"].includes(scene)) ||
          (snow !== undefined && typeof snow !== "boolean") || (reset !== undefined && typeof reset !== "boolean") ||
          (scene === undefined && snow === undefined && !reset)) return;
      if (scene && scene !== "off") {
        interactive.quiz.expireDue();
        if (Object.values(interactive.poll.getStates()).some(p => p.phase === "open") ||
            Object.values(interactive.quiz.getStates()).some(q => q.phase === "open")) {
          reject(socket, "WINTER_BUSY", "Сначала завершите открытый опрос или викторину");
          return;
        }
        leaveQuestions(false);
      }
      store.setWinter({ scene, snow, reset });
      if (usesNames(scene)) pendingNames.add(room);
      broadcastSnapshotNow(deckId);
    });
    let lastShine = 0;
    socket.on('winter:shine', payload => {
      if (role !== 'audience' || !room.isLive || !payload || !store.canShine(payload.started) || Date.now()-lastShine < 1800) return;
      const index = Array.from(store.thanksNames.keys()).indexOf(participant);
      if (index < 0) return;
      lastShine = Date.now();
      winterScreens(deckId).emit('winter:flash', {index, started:payload.started});
    });
    socket.on("winter:light", payload => {
      if (role !== "audience" || !participant || !room.isLive || !Number.isSafeInteger(payload?.round)) return;
      const { round } = payload;
      const count = store.lightWinter(participant, round);
      if (count !== undefined) {
        io.to(participantRoom(participant)).emit("winter:lit", { round });
        winterScreens(deckId).emit("winter:spark", { name: viewerName, count, round });
        scheduleBroadcastSnapshot(deckId);
      } else if (store.litRound(participant) === round) {
        socket.emit("winter:lit", { round });
      }
    });
    const viewerName=socket.data.audienceName || "";
    const replyToActivity=(result:{ok:true}|{ok:false;message:string},code:string,ack?:ActivityAck,choices=false)=>{
      if (choices && participant) {
        io.to(participantRoom(participant)).emit("audience:choices", getChoices(participant));
      }
      if(typeof ack==="function") ack(result);
      if(!result.ok) { reject(socket,code,result.message); return; }
      if (role === "audience") recordAction(room, participant, code);
      scheduleBroadcastSnapshot(deckId);
    };

    socket.on("poll:vote", (payload, ack) => {
      const res=interactive.poll.vote(payload?.pollId,payload?.optionIndex,participant,viewerName);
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
      if (!room.views.stage.slides.some(slide => slide.id === slideId)) return;
      store.setVideoCommand(slideId, action);
      broadcastSnapshotNow(deckId);
    });

    socket.on("qa:screen", ({ open }) => {
      if (role !== "director" || typeof open !== "boolean") return;
      if (!open) { leaveQuestions(); return; }
      store.dismissWinter();
      store.setCurtainOpen(true);
      interactive.qa.screenOpen = true;
      broadcastSnapshotNow(deckId);
    });
    socket.on("qa:ticker", ({ enabled }) => {
      if (role !== "director" || typeof enabled !== "boolean") return;
      interactive.qa.tickerEnabled = enabled;
      broadcastSnapshotNow(deckId);
    });
    socket.on("qa:page", ({ page }) => {
      const old = socket.data.qaPage;
      if (old === undefined || !Number.isSafeInteger(page) || page < -1 || old === page ||
          page > 0 && page * QA_PAGE_SIZE >= (recentQaTotals.get(room) ?? 0)) return;
      socket.leave(`live:${deckId}:qa:${old}`);
      socket.data.qaPage = page;
      socket.join(`live:${deckId}:qa:${page}`);
      scheduleBroadcastSnapshot(deckId);
    });
    socket.on("qa:submit", (payload,ack) => {
      const res=interactive.qa.submit({
        productId: typeof payload?.productId==="string"?payload.productId:null,
        text: typeof payload?.text==="string"?payload.text:"",
        author:viewerName,
        audienceId:participant
      });
      replyToActivity(res,"QA_SUBMIT_ERROR",ack,res.ok);
    });

    socket.on("qa:upvote", (payload,ack) => {
      const res=interactive.qa.toggleUpvote(typeof payload?.questionId==="string"?payload.questionId:"",participant);
      replyToActivity(res,"QA_UPVOTE_ERROR",ack,res.ok);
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
      const ranked = interactive.quiz.isRevealed(quizId);
      const res = interactive.quiz.setPhase(quizId, phase);
      if (!res.ok) {
        reject(socket, "QUIZ_ERROR", res.message);
        return;
      }
      if (phase==="open") {
        store.dismissWinter();
        interactive.lockOthers({kind:"quiz",id:quizId});
      }
      if (phase==="idle" || ranked !== interactive.quiz.isRevealed(quizId)) sendAllChoices();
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
      sendAllChoices();
      broadcastSnapshotNow(deckId);
    });

    socket.on("quiz:resetGroup", ({ groupId }) => {
      if (!assertCanControl()) return;
      const res = interactive.quiz.resetGroup(groupId);
      if (!res.ok) {
        reject(socket, "QUIZ_ERROR", res.message);
        return;
      }
      sendAllChoices();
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

    const showReaction = (burst: import("@annual/shared").ReactionBurstPayload) => {
      io.to(`live:${deckId}:stage`)
        .to(`live:${deckId}:director`)
        .to(`live:${deckId}:speaker`)
        .emit("reaction:burst", burst);
    };
    socket.on("reactions:send", ({ emoji }) => {
      if (store.isBlackout()) return;
      const burst = interactive.reactions.tryCreateBurst(socket.id, emoji, showReaction);
      if (!burst) return;
      if (role === "audience") recordAction(room, participant, "REACTION");
      showReaction(burst);
    });
  };
  io.on("connection", socket => guarded("Socket connection", () => accept(socket), () => socket.disconnect(true)));

  return {
    broadcastDeckAndSnapshot,
    broadcastParticipationReset(deckId) {
      const key = `live:${deckId}`;
      io.to(key).emit("participation:reset");
      io.to(key + ":audience").emit("audience:choices", { polls: {}, quizzes: {}, pollWords: {}, qaVotes: [] });
      broadcastSnapshotNow(deckId);
    },
    disconnectUser: (login) => io.in(`team-login:${login}`).disconnectSockets(true),
    disconnectSession: (token) => io.in(`team-session:${digest(token)}`).disconnectSockets(true),
    disconnectViewers: (deckId) => io.in(`live:${deckId}:viewers`).disconnectSockets(true),
    revokeDeckSockets,
    dispose: () => {
      deckStore.onRevision = undefined;
      closed = true;
      for (const timer of pendingScreens.values()) clearTimeout(timer);
      pendingScreens.clear();
      for (const t of pendingDecks.values()) clearTimeout(t);
      pendingDecks.clear();
      for (const t of coalesceTimers.values()) {
        clearTimeout(t);
      }
      coalesceTimers.clear();
      for (const timer of expiryTimers.values()) clearTimeout(timer);
      expiryTimers.clear();
    }
  };
}

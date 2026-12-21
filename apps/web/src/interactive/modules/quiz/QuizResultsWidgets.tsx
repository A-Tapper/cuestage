import { useState } from "react";
import {
  ALL_QUIZ_GROUPS_ID,
  getQuizGroupsFromDeck,
  type DesignId,
  type InteractiveSnapshot,
  type LeaderboardEntry,
  type PublicPresentationConfig,
  type QuizGroupLeaderboard
} from "@annual/shared";
import { Award, CheckCircle2, RotateCcw, Trophy } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { getSocket } from "../../../app/socketClient";
import { usePresentationStore } from "../../../store/presentationStore";
import { DirectorDialog } from "../../DirectorDialog";
import { audienceLink, needsLocalViewer } from "../../audienceLink";
import "../../live.css";
import { ActivityIllustration, useActivityStyle } from "../../LiveAppearance";
import { artworkUrl } from "../../../handoff/artwork";

function resolveGroupStats(
  groupId: string,
  deck: Pick<PublicPresentationConfig, "slides" | "quizzes">,
  interactive: InteractiveSnapshot,
  fallbackSubtitle?: string
): {
  title: string;
  totalQuestions: number;
  revealedCount: number;
  completedCount: number;
  leaderboard: LeaderboardEntry[];
  pendingRevealIds: string[];
} {
  const byGroup = interactive.leaderboardsByGroup ?? {};
  if (groupId === ALL_QUIZ_GROUPS_ID) {
    const allGroups = Object.values(byGroup);
    const totalQuestions = Object.keys(deck.quizzes).length;
    const revealedCount = allGroups.reduce((s, g) => s + g.revealedCount, 0);
    const completedCount = allGroups.reduce((s, g) => s + g.completedCount, 0);
    const pendingRevealIds = Object.keys(deck.quizzes).filter((qid) => {
      const p = interactive.quizzes[qid]?.phase;
      return p === "open" || p === "locked";
    });
    return {
      title: fallbackSubtitle?.trim() || "Общий рейтинг квизов",
      totalQuestions,
      revealedCount,
      completedCount,
      leaderboard: interactive.leaderboard,
      pendingRevealIds
    };
  }

  const snapGroup: QuizGroupLeaderboard | undefined = byGroup[groupId];
  const deckGroup = getQuizGroupsFromDeck(deck).find((g) => g.groupId === groupId);
  const questionIds = snapGroup?.questionIds ?? deckGroup?.questionIds ?? [];
  const title = snapGroup?.title || deckGroup?.title || fallbackSubtitle?.trim() || "Квиз";
  const pendingRevealIds = questionIds.filter((qid) => {
    const p = interactive.quizzes[qid]?.phase;
    return p === "open" || p === "locked";
  });
  return {
    title,
    totalQuestions: questionIds.length,
    revealedCount:
      snapGroup?.revealedCount ??
      questionIds.filter((qid) => interactive.quizzes[qid]?.phase === "revealed").length,
    completedCount:
      snapGroup?.completedCount ??
      questionIds.filter((qid) => {
        const p = interactive.quizzes[qid]?.phase;
        return p === "locked" || p === "revealed";
      }).length,
    leaderboard: snapGroup?.leaderboard ?? [],
    pendingRevealIds
  };
}

export function QuizResultsStageWidget({
  groupId,
  headline,
  subtitle,
  deck,
  interactive,
  design = "bets"
}: {
  groupId: string;
  headline: string;
  subtitle?: string;
  deck: PublicPresentationConfig;
  interactive: InteractiveSnapshot;
  design?: DesignId;
}) {
  const stats = resolveGroupStats(groupId, deck, interactive, subtitle);
  const top = stats.leaderboard.slice(0, 10);
  const style = useActivityStyle();
  const url = audienceLink(deck);
  const joinUrl = deck.id && !needsLocalViewer(url) ? url : undefined;

  return (
    <div className="live-frame">
      <div className={`live-slide live-${design} live-results`}>
        <div className="live-body">
          <div className="live-meta">
            <span>{stats.title}</span>
            <strong>Итоги квиза</strong>
            <span>
              {stats.totalQuestions > 0
                ? `Раскрыто ${stats.revealedCount} из ${stats.totalQuestions}`
                : "Вопросы ещё не добавлены"}
            </span>
          </div>
          <h2 style={{ fontSize: `calc(var(--act-size) * ${headline.length > 72 ? 3.1 : 3.8}cqw)` }}>
            {headline || `Итоги · ${stats.title}`}
          </h2>

          {top.length > 0 ? (
            <div className="live-podium" data-dense={top.length > 5}>
              {top.map((entry, i) => (
                <div key={entry.audienceId} className="live-podium-row" data-top={i < 3}>
                  <b>{i + 1}</b>
                  <span>{entry.name}</span>
                  <small>{entry.correctCount} верн.</small>
                  <strong>{entry.score}</strong>
                </div>
              ))}
            </div>
          ) : (
            <div className="live-empty">
              <Trophy size={40} />
              <div>
                <strong>Таблица лидеров пока пуста</strong>
                <p>
                  {stats.pendingRevealIds.length > 0
                    ? "Ведущий ещё не раскрыл баллы — нажмите «Подвести итоги квиза» в пульте."
                    : "Когда участники ответят на вопросы и ведущий подведёт итоги, здесь появится рейтинг."}
                </p>
              </div>
            </div>
          )}
        </div>

        <aside>
          {style.side === "image" ? <ActivityIllustration fallback={<img alt="" src={artworkUrl("spot/question")}/>}/> : joinUrl ? (
            <div className="live-join">
              <h3>Экран зрителя</h3>
              <QRCodeSVG value={joinUrl} size={240} level="M" fgColor="#1f1b2e" title="Войти по QR-коду" />
              <span>{joinUrl.replace(/^https?:\/\//, "")}</span>
            </div>
          ) : (
            <div className="live-ranks">
              <h3>
                <Award /> Лидер
              </h3>
              {top[0] ? (
                <div>
                  <small>1</small>
                  <span>{top[0].name}</span>
                  <b>{top[0].score}</b>
                </div>
              ) : (
                <p style={{ fontSize: "1.35cqw", color: "#5f5a70", margin: 0 }}>
                  Ожидаем подведения итогов
                </p>
              )}
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}

export function QuizResultsAudienceWidget({
  groupId,
  headline,
  subtitle,
  deck,
  interactive
}: {
  groupId: string;
  headline: string;
  subtitle?: string;
  deck: PublicPresentationConfig;
  interactive: InteractiveSnapshot;
}) {
  const participantId = usePresentationStore((s) => s.participantId);
  const stats = resolveGroupStats(groupId, deck, interactive, subtitle);
  const rank = stats.leaderboard.findIndex((e) => e.audienceId === participantId);

  return (
    <section className="aud-card aud-ranking">
      <div className="aud-flex aud-meta">
        <strong>
          <Trophy size={17} /> {stats.title}
        </strong>
        {rank >= 0 && <span>Вы на {rank + 1}-м месте · {stats.leaderboard[rank].score} б.</span>}
      </div>
      <h2>{headline || `Итоги: ${stats.title}`}</h2>
      <div className="aud-helper" role="status" data-success={stats.leaderboard.length > 0}>
        {stats.leaderboard.length > 0
          ? `Учтено вопросов: ${stats.revealedCount} из ${stats.totalQuestions}.`
          : stats.pendingRevealIds.length > 0
            ? "Ведущий скоро раскроет итоговый рейтинг."
            : "Пока нет начисленных баллов."}
      </div>
      {stats.leaderboard.map((entry, i) => (
        <div key={entry.audienceId} className="aud-flex" data-self={rank === i}>
          <span>
            {i + 1}. {entry.name} ({entry.correctCount} верн.)
          </span>
          <b>{entry.score}</b>
        </div>
      ))}
    </section>
  );
}

export function QuizResultsDirectorControls({
  groupId,
  subtitle,
  deck,
  interactive
}: {
  groupId: string;
  subtitle?: string;
  deck: PublicPresentationConfig;
  interactive: InteractiveSnapshot;
}) {
  const [confirmReset, setConfirmReset] = useState(false);
  const stats = resolveGroupStats(groupId, deck, interactive, subtitle);

  function revealAll() {
    const socket = getSocket();
    if (!socket?.connected) return;
    const snapshot = usePresentationStore.getState().snapshot;
    if (!snapshot?.curtainOpen) socket.emit("curtain:setOpen", { open: true });
    if (snapshot?.interactive.featuredQaId) socket.emit("qa:feature", { questionId: null });
    socket.emit("quiz:revealGroup", { groupId });
  }

  function resetAll() {
    const socket = getSocket();
    if (!socket?.connected) return;
    socket.emit("quiz:resetGroup", { groupId });
    setConfirmReset(false);
  }

  return (
    <section className="dc-round">
      <div>
        <strong>
          <Trophy size={17} /> Итоги: {stats.title}
        </strong>
        <span>
          Вопросов: {stats.totalQuestions} · Раскрыто: {stats.revealedCount}
          {stats.pendingRevealIds.length > 0 ? ` · Ждут итогов: ${stats.pendingRevealIds.length}` : ""}
        </span>
      </div>
      <div>
        <button
          className="dc-btn dc-primary"
          disabled={stats.pendingRevealIds.length === 0}
          onClick={revealAll}
        >
          <CheckCircle2 />
          {stats.pendingRevealIds.length > 0 ? "Подвести итоги квиза" : "Итоги показаны"}
        </button>
        {stats.totalQuestions > 0 && (
          <button
            className="dc-btn dc-icon"
            title="Сбросить все вопросы этого квиза"
            aria-label="Сбросить все вопросы этого квиза"
            onClick={() => setConfirmReset(true)}
          >
            <RotateCcw />
          </button>
        )}
      </div>

      {confirmReset && (
        <DirectorDialog title="Сбросить квиз?" close={() => setConfirmReset(false)}>
          <p>
            Будут удалены ответы и баллы только для вопросов квиза «{stats.title}» ({stats.totalQuestions} шт.).
            Остальные квизы и опросы презентации не затронутся.
          </p>
          <footer>
            <button className="dc-btn" onClick={() => setConfirmReset(false)}>
              Отмена
            </button>
            <button className="dc-btn dc-danger" onClick={resetAll}>
              Сбросить квиз
            </button>
          </footer>
        </DirectorDialog>
      )}
    </section>
  );
}

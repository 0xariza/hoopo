"use client";

import {
  isTrackReference,
  useChat,
  useConnectionQualityIndicator,
  useConnectionState,
  useLocalParticipant,
  useParticipantAttributes,
  useParticipants,
  useRoomContext,
  useSpeakingParticipants,
  useTracks,
  type TrackReferenceOrPlaceholder,
} from "@livekit/components-react";
import {
  ConnectionQuality,
  ConnectionState,
  DisconnectReason,
  RoomEvent,
  Track,
  type LocalAudioTrack,
  type LocalVideoTrack,
  type RemoteParticipant,
  type ScreenShareCaptureOptions,
} from "livekit-client";
import {
  AudioLines,
  ClipboardList,
  Eye,
  Share,
  Ellipsis,
  Hand,
  LayoutGrid,
  Maximize,
  ScreenShare,
  MessageCircle,
  Minimize2,
  MonitorPlay,
  MonitorUp,
  Pin,
  PanelRight,
  PictureInPicture2,
  Presentation,
  PinOff,
  SmilePlus,
  SwitchCamera,
  Unplug,
  Users,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState, useTransition, type CSSProperties, type ReactNode } from "react";
import { endClassAction, setShareAction } from "@/server/live/actions";
import type { Locale } from "@/i18n/routing";
import { formatNumber } from "@/lib/format";
import { canAutoFloat } from "@/lib/float-window";
import { columnFaceHeight, gridTileSize } from "@/lib/video-grid";
import {
  useActiveSpeaker,
  useAudioOnly,
  useBoxSize,
  useFaceSlots,
  useMediaQuery,
  useNarrow,
  useNow,
  useTalkingWhileMuted,
  useWakeLock,
} from "./hooks";
import { FloatingFaces } from "./floating-faces";
import { FloatWindow, floatSupported, useFloatWindow } from "./float-window";
import { ChatPanel, ConfirmDialog, PeoplePanel, VisitorPanel } from "./panels";
import { ReactionStream, ReactionTray, useReactions } from "./reactions";
import { BarButton, BarMedia, BarMenu, Dock, LeaveButton, type BarMenuItem } from "./board-bar";
import { SignalButton } from "./signal";
import { useClassBoard, type BarSlots } from "./live-board";
import { ShareView } from "./share-view";
import { Tile, isGuest, isTeacher, nameOf, type TileAction } from "./tile";
import type { ClassroomInfo } from "./types";

/** Why someone vanished that means their network, not a choice (unknown counts too). */
const NETWORK_REASONS = new Set<DisconnectReason>([
  DisconnectReason.SIGNAL_CLOSE,
  DisconnectReason.CONNECTION_TIMEOUT,
  DisconnectReason.MEDIA_FAILURE,
  DisconnectReason.STATE_MISMATCH,
  DisconnectReason.SERVER_SHUTDOWN,
  DisconnectReason.MIGRATION,
]);

// "detail": on a weak link the browser drops frames, not sharpness, so slide text stays readable.
// Not LiveKit's forced 1080p: a window that isn't 16:9 got cropped to it, so the learners saw only
// part of the page. 0 x 0 means the window's own size.
const SHARE_OPTIONS: ScreenShareCaptureOptions = {
  audio: true,
  contentHint: "detail",
  resolution: { width: 0, height: 0, frameRate: 15 },
};

type PanelName = "people" | "chat" | "visitor" | null;
/** The video view's layouts (design: canvas “Hoopo — Video call mode”). */
const VIEWS = [
  ["grid", LayoutGrid],
  ["speaker", PanelRight],
  ["solo", PictureInPicture2],
] as const;
type View = (typeof VIEWS)[number][0];

/** The live room (design: Hoopo dark room). Rendered inside <LiveKitRoom>. */
export function Room({
  info,
  startAudioOnly,
  onLeave,
}: {
  info: ClassroomInfo;
  startAudioOnly: boolean;
  onLeave: () => void;
}) {
  const t = useTranslations("Classroom");
  const tb = useTranslations("Board");
  const locale = useLocale() as Locale;
  const room = useRoomContext();
  const narrow = useNarrow();
  const landscapePhone = useMediaQuery("(orientation: landscape) and (max-height: 500px)");
  // The room never scrolls the page: a pan or pinch on the board must not drag the whole page.
  useEffect(() => {
    const el = document.documentElement;
    const was = [el.style.overflow, el.style.overscrollBehavior];
    el.style.overflow = "hidden";
    el.style.overscrollBehavior = "none";
    return () => {
      [el.style.overflow, el.style.overscrollBehavior] = was;
    };
  }, []);
  const portrait = useMediaQuery("(orientation: portrait)");
  const tablet = useMediaQuery("(min-width: 768px) and (max-width: 1023px)");
  const state = useConnectionState();
  const participants = useParticipants();
  const { localParticipant, isMicrophoneEnabled, microphoneTrack } = useLocalParticipant();
  const { attributes: mine } = useParticipantAttributes({ participant: localParticipant });
  // Mona's visitor panel starts open beside the call; on a phone it would cover the call.
  const [panel, setPanel] = useState<PanelName>(info.visitor && !narrow ? "visitor" : null);
  const [leaving, setLeaving] = useState(false);
  const [ending, startEnding] = useTransition();
  const [endFailed, setEndFailed] = useState(false);
  const [audioOnly, setAudioOnly] = useState(startAudioOnly);
  const [pinned, setPinned] = useState<string | null>(null);
  // The video view's layout, yours alone. Until you pick one it follows how many are here.
  const [picked, setPicked] = useState<View | null>(null);
  // The room's top bar, which the board's own bar joins.
  const [barHost, setBarHost] = useState<HTMLElement | null>(null);
  // A phone typing in the chat: the board folds to a strip and the bottom bar steps aside.
  const [typing, setTyping] = useState(false);
  // A phone's board full screen, upright or sideways.
  const [boardFull, setBoardFull] = useState(false);
  // The shared screen the teacher left for the board (it comes back from the bar).
  const [hiddenShare, setHiddenShare] = useState<string | null>(null);
  const speaking = useSpeakingParticipants();
  const [reacting, setReacting] = useState(false);
  const reactions = useReactions(t("you"));
  const chat = useChat();
  // Chat messages from others after this moment count as unread while the chat is closed.
  const [seenAt, setSeenAt] = useState(() => Date.now());
  const teacher = info.role === "teacher";
  // A class session's teacher may end it for everyone (not a level check: that has no board).
  const canEnd = teacher && info.moderation && !!info.board;
  const board = useClassBoard(info);
  // Closing the board also ends its full screen on a phone.
  const [boardWas, setBoardWas] = useState(false);
  if (board.open !== boardWas) {
    setBoardWas(board.open);
    if (!board.open) setBoardFull(false);
  }
  const [full, setFull] = useState(false);
  useEffect(() => {
    const on = () => setFull(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", on);
    return () => document.removeEventListener("fullscreenchange", on);
  }, []);
  useWakeLock();
  const [grid, gridSize] = useBoxSize<HTMLUListElement>();
  useAudioOnly(room, audioOnly);

  const tracks = useTracks(
    [
      { source: Track.Source.Camera, withPlaceholder: true },
      { source: Track.Source.ScreenShare, withPlaceholder: false },
    ],
    { onlySubscribed: false },
  );
  const self = tracks.find((tr) => tr.participant.isLocal && tr.source === Track.Source.Camera);
  const anyShare = tracks.find(
    (tr) => isTrackReference(tr) && tr.source === Track.Source.ScreenShare,
  );
  const presenting = !!anyShare?.participant.isLocal;
  // While you present, the class follows you in a small always-on-top window (see float-window).
  const surface = localParticipant
    .getTrackPublication(Track.Source.ScreenShare)
    ?.track?.mediaStreamTrack.getSettings().displaySurface;
  const wholeScreen = presenting && !canAutoFloat(surface);
  // You see what you share (what everyone sees), except a whole screen or tab, which would show
  // the room inside itself forever: a "presenting" card instead.
  const share = presenting && surface !== "window" ? undefined : anyShare;
  const [floatWin, openFloat] = useFloatWindow(presenting, !narrow && !wholeScreen);
  // Free places fill in this order: Mona, raised hands, then joining order (see useFaceSlots).
  const rank = (tr: TrackReferenceOrPlaceholder) =>
    isTeacher(tr.participant) ? 0 : tr.participant.attributes.hand === "1" ? 1 : 2;
  const others = tracks
    .filter((tr) => !tr.participant.isLocal && tr.source === Track.Source.Camera)
    .sort((a, b) => rank(a) - rank(b));
  const speakerId = useActiveSpeaker(
    others.map((tr) => tr.participant.identity),
    speaking.map((p) => p.identity),
  );
  const teacherHere = teacher || participants.some((p) => isTeacher(p) && !p.isLocal);
  const teacherName =
    board.teacherName || nameOf(participants.find((p) => isTeacher(p)) ?? { identity: "" });

  const unread =
    panel === "chat"
      ? 0
      : chat.chatMessages.filter((m) => !m.from?.isLocal && m.timestamp > seenAt).length;
  const hands = participants.filter((p) => p.attributes.hand === "1").length;
  const handUp = mine?.hand === "1";
  const myTurn = mine?.turn === "1";
  // Mona lets a learner share their screen; phones can't share a screen at all.
  const canShare = teacher || mine?.share === "1";
  const shareNotice = !teacher && !narrow && canShare && !localParticipant.isScreenShareEnabled;
  const n = (v: number) => formatNumber(v, locale);
  const showPanel = (name: PanelName) => {
    if (panel === "chat" || name === "chat") setSeenAt(Date.now());
    setPanel(name);
  };
  const toggle = (name: PanelName) => showPanel(panel === name ? null : name);

  // A connection that stays weak for 20 seconds gets an offer to drop video (once per class).
  const { quality } = useConnectionQualityIndicator({ participant: localParticipant });
  const weak = quality === ConnectionQuality.Poor || quality === ConnectionQuality.Lost;
  const [weakLong, setWeakLong] = useState(false);
  const [offered, setOffered] = useState(false);
  useEffect(() => {
    if (!weak) return;
    const id = setTimeout(() => setWeakLong(true), 20_000);
    return () => {
      clearTimeout(id);
      setWeakLong(false);
    };
  }, [weak]);
  const [talkingMuted, dismissMuted] = useTalkingWhileMuted(
    microphoneTrack?.track as LocalAudioTrack | undefined,
    !isMicrophoneEnabled,
  );

  // The teacher gets a quiet heads-up five minutes before the end.
  const now = useNow();
  const left = info.endsAt.getTime() - now.getTime();
  const [endNoted, setEndNoted] = useState(false);
  const fiveLeft = teacher && !endNoted && left > 0 && left <= 5 * 60_000;

  // People whose connection dropped (not those who left) stay listed until they're back, at most
  // two minutes, so a silent tile isn't mistaken for a silent learner.
  const [dropped, setDropped] = useState<{ identity: string; name: string }[]>([]);
  useEffect(() => {
    const without = (identity: string) => (list: typeof dropped) =>
      list.filter((d) => d.identity !== identity);
    const gone = (p: RemoteParticipant, reason?: DisconnectReason) => {
      if (reason !== undefined && !NETWORK_REASONS.has(reason)) return;
      setDropped((list) => [
        ...without(p.identity)(list),
        { identity: p.identity, name: nameOf(p) },
      ]);
      setTimeout(() => setDropped(without(p.identity)), 120_000);
    };
    const back = (p: RemoteParticipant) => setDropped(without(p.identity));
    room.on(RoomEvent.ParticipantDisconnected, gone);
    room.on(RoomEvent.ParticipantConnected, back);
    return () => {
      room.off(RoomEvent.ParticipantDisconnected, gone);
      room.off(RoomEvent.ParticipantConnected, back);
    };
  }, [room]);

  const goAudioOnly = () => {
    setAudioOnly(true);
    localParticipant.setCameraEnabled(false);
  };
  // The way back is as short as the way out: one tap brings your camera and everyone's video back.
  const goVideo = () => {
    setAudioOnly(false);
    localParticipant.setCameraEnabled(true);
  };

  const notice: NoticeProps | null = endFailed
    ? { text: t("errors.failed"), tone: "info", onDismiss: () => setEndFailed(false) }
    : state === ConnectionState.Connecting
      ? { text: t("notice.connecting"), tone: "info" }
      : state === ConnectionState.Reconnecting || state === ConnectionState.SignalReconnecting
        ? { text: t("notice.reconnecting"), tone: "info" }
        : talkingMuted
          ? {
              text: t("notice.mutedTalking"),
              tone: "turn",
              action: {
                label: t("controls.micOn"),
                onClick: () => localParticipant.setMicrophoneEnabled(true),
              },
              onDismiss: dismissMuted,
            }
          : myTurn
            ? { text: t("notice.myTurn"), tone: "turn" }
            : shareNotice
              ? {
                  text: t("notice.mayShare"),
                  tone: "turn",
                  action: {
                    label: t("controls.share"),
                    onClick: () => localParticipant.setScreenShareEnabled(true).catch(() => {}),
                  },
                }
              : handUp
                ? { text: t("notice.handUp"), tone: "hand" }
                : weakLong && !audioOnly && !offered
                  ? {
                      text: t("notice.weak"),
                      tone: "info",
                      action: {
                        label: t("controls.audioOnly"),
                        onClick: () => {
                          goAudioOnly();
                          setOffered(true);
                        },
                      },
                      onDismiss: () => setOffered(true),
                    }
                  : fiveLeft
                    ? {
                        text: t("notice.fiveLeft"),
                        tone: "info",
                        onDismiss: () => setEndNoted(true),
                      }
                    : !teacherHere
                      ? { text: t("notice.noTeacher"), tone: "info" }
                      : audioOnly
                        ? {
                            text: t("notice.audioOnly"),
                            tone: "info",
                            action: { label: t("controls.showVideo"), onClick: goVideo },
                          }
                        : null;

  // Pinned beats a shared screen, which beats the board, which beats the speaker. Pins are yours
  // alone: nobody else's view changes.
  const keyOf = (tr: TrackReferenceOrPlaceholder) => `${tr.participant.identity}-${tr.source}`;
  const pinnedTrack = pinned ? tracks.find((tr) => keyOf(tr) === pinned) : undefined;
  const speaker = others.find((tr) => tr.participant.identity === speakerId);
  const view = picked ?? (others.length > 1 ? "grid" : "solo");
  // A shared screen takes the board's place; the teacher may go back to the board meanwhile.
  const shareShown = share && !(board.open && hiddenShare === keyOf(share)) ? share : undefined;
  // An open board is what everyone sees, the teacher too: nobody is left on it alone.
  const boardShown = board.open && !pinnedTrack && !shareShown && !presenting;
  // A pinned person, a screen or the "presenting" card takes the big spot whatever the layout.
  const freeView = !boardShown && !pinnedTrack && !shareShown && !presenting;
  const gridView = freeView && view === "grid";
  const soloView = freeView && view === "solo";
  // A phone gives a shared screen its whole width, with the faces under it.
  const phoneShare = narrow && !boardShown && !pinnedTrack && (!!shareShown || presenting);
  const main =
    boardShown || gridView
      ? undefined
      : (pinnedTrack ?? shareShown ?? (presenting ? undefined : speaker));

  // ---- faces: a fixed number of places, the talker comes in where the quietest was ----
  const [faceBox, faceSize] = useBoxSize<HTMLUListElement>();
  const cams = [...others, ...(self ? [self] : [])].filter((tr) => tr !== main);
  const byId = new Map(cams.map((tr) => [tr.participant.identity, tr]));
  const leadTrack = teacher ? undefined : others.find((tr) => isTeacher(tr.participant));
  // On a wide screen the faces over the board are a column that shrinks to fit, so everyone shows.
  const faceColumn = boardShown && !narrow && !landscapePhone;
  const places =
    narrow && (boardShown || phoneShare)
      ? teacher || phoneShare
        ? Math.floor((faceSize.width + 8) / 72) || 4
        : 7
      : narrow && gridView
        ? 6
        : boardShown && landscapePhone
          ? 4
          : 12;
  const faceIds = useFaceSlots(
    cams.map((tr) => tr.participant.identity),
    // The last place says "+N" when there are more people than places.
    cams.length > places ? places - 1 : places,
    [leadTrack?.participant.identity, self?.participant.identity].filter(
      (id): id is string => !!id,
    ),
    speaking.map((p) => p.identity),
    participants.filter((p) => p.attributes.hand === "1").map((p) => p.identity),
  );
  const placed = faceIds.flatMap((id) => byId.get(id) ?? []);
  // On a call you come last; over the board the faces keep the places they were given.
  const faces = boardShown
    ? placed
    : [...placed.filter((tr) => tr !== self), ...placed.filter((tr) => tr === self)];
  const hidden = cams.length - faces.length;
  const gridCount = faces.length + (hidden > 0 ? 1 : 0);
  // Beside the speaker everyone shows: the faces get smaller when the column is full.
  const columnWidth = narrow ? 80 : tablet || landscapePhone ? 148 : 224;
  const columnHeight = columnFaceHeight(
    faceSize.height,
    gridCount,
    narrow ? 107 : (columnWidth * 9) / 16,
    8,
  );

  const pinAction = (tr: TrackReferenceOrPlaceholder): TileAction =>
    pinned === keyOf(tr)
      ? { label: t("tile.unpin"), icon: PinOff, onClick: () => setPinned(null) }
      : { label: t("tile.pin"), icon: Pin, onClick: () => setPinned(keyOf(tr)) };
  const tile = (
    tr: TrackReferenceOrPlaceholder,
    size: "large" | "small" | "pip" = "large",
    fill = false,
    bare = false,
  ) => (
    <Tile
      trackRef={tr}
      size={size}
      fill={fill}
      bare={bare}
      self={tr.participant.isLocal}
      // A screen comes back by unpinning whoever replaced it, so it needs no menu; a phone's small
      // faces are too small for one.
      actions={
        tr.source === Track.Source.ScreenShare || (narrow && size !== "large")
          ? undefined
          : [pinAction(tr)]
      }
    />
  );
  const plus = (className = "", style?: CSSProperties) =>
    hidden > 0 && (
      <li className={`min-h-0 min-w-0 ${className}`} style={style}>
        <button
          type="button"
          aria-label={t("stage.moreFaces", { count: hidden })}
          onClick={() => showPanel("people")}
          className="grid size-full min-h-11 place-items-center rounded-[14px] border border-room-line bg-room-card text-lg font-bold text-room-ink hover:bg-room-raised"
        >
          {t("stage.plusN", { count: hidden })}
        </button>
      </li>
    );
  const face = (tr: TrackReferenceOrPlaceholder, className = "", fill = false) => (
    <li
      key={keyOf(tr)}
      className={`min-h-0 min-w-0 motion-safe:animate-[fade-in_.3s_ease-out] ${className}`}
    >
      {tile(tr, "small", fill)}
    </li>
  );

  // ---- what fills the big spot ----
  const shareBelow = (tr: TrackReferenceOrPlaceholder) =>
    tr.participant.isLocal ? (
      <>
        <button
          type="button"
          onClick={() => localParticipant.setScreenShareEnabled(false)}
          className="min-h-11 rounded-pill bg-room-teal px-5 font-bold text-room"
        >
          {t("controls.stopShare")}
        </button>
        {!teacher && (
          <p className="text-sm text-room-muted">{t("stage.mayRevoke", { name: teacherName })}</p>
        )}
      </>
    ) : teacher && !isTeacher(tr.participant) ? (
      <button
        type="button"
        onClick={() => setShareAction(info.sessionId, tr.participant.identity, false)}
        className="min-h-11 rounded-pill border border-room-cinnamon px-5 font-bold text-room-cinnamon-ink"
      >
        {t("stage.revoke")}
      </button>
    ) : null;
  const presentingCard = (
    <PresentingCard
      wholeScreen={wholeScreen}
      canFloat={!narrow && !wholeScreen && !floatWin && floatSupported()}
      note={teacher ? undefined : t("stage.mayRevoke", { name: teacherName })}
      onFloat={() => openFloat().catch(() => {})}
      onStop={() => localParticipant.setScreenShareEnabled(false)}
    />
  );

  // ---- controls ----
  const setAudio = (on: boolean) => (on ? goAudioOnly() : goVideo());
  const sig = (
    <SignalButton audioOnly={audioOnly} onAudioOnly={setAudio} up={!boardShown && !narrow} />
  );
  // The teacher who went back to the board gets the shared screen back from here.
  const shareChip = share && !shareShown && (
    <BarButton
      icon={MonitorUp}
      label={t("stage.screen", { name: nameOf(share.participant) })}
      text={t("stage.screen", { name: nameOf(share.participant) })}
      onClick={() => setHiddenShare(null)}
    />
  );
  const lead = (
    <>
      {sig}
      {shareChip}
    </>
  );
  // The class's name on the board's bar, as on the video's.
  const boardTitle = (
    <p className="max-w-40 min-w-0 truncate px-1 text-sm font-semibold lg:max-w-60">{info.title}</p>
  );
  const leave = <LeaveButton label={t("controls.leave")} onClick={() => setLeaving(true)} />;
  const handButton = (
    <BarButton
      icon={Hand}
      hand
      label={handUp ? t("controls.handDown") : t("controls.handUp")}
      pressed={handUp}
      onClick={() => localParticipant.setAttributes({ hand: handUp ? "" : "1" })}
    />
  );
  const reactButton = (
    <BarButton
      icon={SmilePlus}
      label={t("controls.react")}
      pressed={reacting}
      onClick={() => setReacting(!reacting)}
    />
  );
  // Mona's visitor panel keeps its button; the board's bar has the people list in the ⋮ menu.
  const peopleSlot = !teacher ? (
    handButton
  ) : info.visitor ? (
    <BarButton
      icon={ClipboardList}
      label={t("visitor.button")}
      pressed={panel === "visitor"}
      onClick={() => toggle("visitor")}
    />
  ) : null;
  // Class | Board: the board and everything about it lives in board view only. The teacher's switch
  // opens and closes the board for everyone.
  const onBoard = boardShown;
  const toBoard = () => {
    if (!board.open) board.toggle();
    setPinned(null);
    if (share) setHiddenShare(keyOf(share));
  };
  // One button, its icon where it takes you: the board from the video, the video from the board
  // (not the plain camera: that is the button next to it).
  const viewSwitch = teacher && board.available && (
    <BarButton
      icon={onBoard ? MonitorPlay : Presentation}
      label={
        onBoard
          ? t("controls.viewClass")
          : board.open
            ? t("controls.boardOpen")
            : t("controls.viewBoard")
      }
      // Only a computer's row of call buttons has room for the word.
      text={!onBoard && !narrow && !tablet && !landscapePhone ? t("controls.viewBoard") : undefined}
      onClick={onBoard ? board.toggle : toBoard}
    />
  );
  const flip = async () => {
    const cam = localParticipant.getTrackPublication(Track.Source.Camera)?.track as
      LocalVideoTrack | undefined;
    const facing = cam?.mediaStreamTrack.getSettings().facingMode;
    await cam?.restartTrack({ facingMode: facing === "environment" ? "user" : "environment" });
  };
  const toggleShare = () =>
    localParticipant
      .setScreenShareEnabled(!localParticipant.isScreenShareEnabled, SHARE_OPTIONS)
      .catch(() => {});
  const peopleLabel = hands ? t("controls.peopleHands", { count: hands }) : t("controls.people");
  // The board's bar and small screens have no room for these; a computer's call has buttons.
  const compact = onBoard || narrow || landscapePhone;
  const moreItems: (BarMenuItem | null)[] = [
    compact
      ? {
          icon: MessageCircle,
          label: t("controls.chat"),
          hint: unread ? n(unread) : undefined,
          onClick: () => toggle("chat"),
        }
      : null,
    info.visitor || !compact
      ? null
      : {
          icon: Users,
          label: peopleLabel,
          hint: teacher ? n(participants.length) : undefined,
          onClick: () => toggle("people"),
        },
    compact && (teacher || (narrow && !onBoard))
      ? { icon: SmilePlus, label: t("controls.reactLabel"), onClick: () => setReacting(!reacting) }
      : null,
    !teacher && onBoard
      ? { icon: Share, label: tb("export"), onClick: () => board.downloadPdf() }
      : null,
    ...(compact && freeView
      ? VIEWS.map(([name, icon]) => ({
          icon,
          label: t(`header.${name}`),
          pressed: view === name,
          onClick: () => setPicked(name),
        }))
      : []),
    canShare && !narrow && (!teacher || compact)
      ? {
          icon: ScreenShare,
          label: localParticipant.isScreenShareEnabled
            ? t("controls.stopShare")
            : t("controls.share"),
          pressed: localParticipant.isScreenShareEnabled,
          onClick: toggleShare,
        }
      : null,
    {
      icon: AudioLines,
      label: audioOnly ? t("controls.showVideo") : t("controls.audioOnly"),
      onClick: () => setAudio(!audioOnly),
    },
    narrow && onBoard && localParticipant.isCameraEnabled
      ? { icon: SwitchCamera, label: t("controls.flip"), onClick: () => flip().catch(() => {}) }
      : null,
    narrow
      ? null
      : {
          icon: Maximize,
          label: full ? t("stage.exitFullscreen") : t("stage.fullscreen"),
          pressed: full,
          onClick: () =>
            (document.fullscreenElement
              ? document.exitFullscreen()
              : document.documentElement.requestFullscreen()
            ).catch(() => {}),
        },
  ].filter((item) => !!item);
  const moreMenu = (
    <BarMenu
      icon={Ellipsis}
      label={t("controls.more")}
      dot={compact && unread > 0}
      items={moreItems.filter((i): i is BarMenuItem => !!i)}
      footer={`${t("header.elapsed")} · ${elapsedText(now, info.startsAt, locale)}`}
    />
  );
  const mic = <BarMedia source={Track.Source.Microphone} />;
  const cam = (
    <BarMedia source={Track.Source.Camera} onExitAudioOnly={audioOnly ? goVideo : undefined} />
  );
  // The room's own controls at the end of the board's bar (desktop and tablet).
  const trail = (
    <div className="flex items-center gap-1">
      {viewSwitch}
      <span aria-hidden="true" className="w-1" />
      {mic}
      {cam}
      {peopleSlot}
      {!teacher && reactButton}
      {moreMenu}
      {leave}
    </div>
  );
  // ---- the video view's own controls: round buttons in the middle of the bottom edge ----
  const time = (
    <span title={t("header.elapsed")} className="shrink-0 text-sm text-room-muted tabular-nums">
      <span className="sr-only">{t("header.elapsed")} </span>
      {elapsedText(now, info.startsAt, locale)}
    </span>
  );
  // Alone with one person, their name stands where the class's name was.
  const other = soloView ? main?.participant : undefined;
  const callTitle = !other
    ? info.title
    : isTeacher(other)
      ? `${nameOf(other)} · ${t("teacher")}`
      : isGuest(other)
        ? `${nameOf(other)} · ${t("guest")}`
        : nameOf(other);
  const callInfo = (
    <div className="flex min-w-0 items-center gap-1.5">
      {sig}
      <p className="min-w-0 truncate text-[15px] font-bold">{callTitle}</p>
      {time}
    </div>
  );
  const callButtons = (
    <>
      {mic}
      {cam}
      {viewSwitch}
      {peopleSlot}
      {teacher && (
        <BarButton
          icon={ScreenShare}
          label={
            localParticipant.isScreenShareEnabled ? t("controls.stopShare") : t("controls.share")
          }
          pressed={localParticipant.isScreenShareEnabled}
          onClick={toggleShare}
        />
      )}
      {reactButton}
      {moreMenu}
      {leave}
    </>
  );
  const callSide = (
    <>
      {/* While a screen or a pinned person has the big spot a layout would change nothing. */}
      {freeView && (
        <BarMenu
          icon={LayoutGrid}
          label={t("header.layout")}
          title={t("header.layout")}
          items={VIEWS.map(([name, icon]) => ({
            icon,
            art: <ViewArt view={name} />,
            label: t(`header.${name}`),
            note: t(`header.${name}Note`),
            pressed: view === name,
            onClick: () => setPicked(name),
          }))}
        />
      )}
      {!info.visitor && (
        <BarButton
          icon={Users}
          label={peopleLabel}
          badge={teacher && hands ? n(hands) : undefined}
          pressed={panel === "people"}
          onClick={() => toggle("people")}
        />
      )}
      <BarButton
        icon={MessageCircle}
        label={unread ? t("controls.chatUnread", { count: unread }) : t("controls.chat")}
        dot={unread > 0}
        pressed={panel === "chat"}
        onClick={() => toggle("chat")}
      />
    </>
  );
  // Five at most, so each stays big enough for a thumb; the rest is in ⋮.
  const phoneDock = (
    <Dock className="justify-between rounded-full bg-room-card/90 p-2 [&_[data-tip]]:hidden">
      {mic}
      {cam}
      {viewSwitch || peopleSlot}
      {moreMenu}
      {leave}
    </Dock>
  );

  // ---- the panel ----
  const panelTab = (name: "chat" | "people", label: ReactNode) => (
    <button
      type="button"
      role="tab"
      aria-selected={panel === name}
      onClick={() => showPanel(name)}
      className={`min-h-11 rounded-[12px] px-3.5 text-[15px] font-bold ${
        panel === name ? "bg-room-raised text-room-ink" : "text-room-muted hover:text-room-ink"
      }`}
    >
      {label}
    </button>
  );
  const tabs = (
    <div role="tablist" className="flex gap-1">
      {panelTab("chat", t("controls.chat"))}
      {panelTab("people", `${t("controls.people")} ${n(participants.length)}`)}
    </div>
  );
  const panelEl =
    panel === "chat" ? (
      <ChatPanel
        chat={chat}
        narrow={narrow}
        locale={locale}
        tabs={tabs}
        onTyping={setTyping}
        onClose={() => showPanel(null)}
      />
    ) : panel === "visitor" && info.visitor ? (
      <VisitorPanel visitor={info.visitor} narrow={narrow} onClose={() => showPanel(null)} />
    ) : panel === "people" ? (
      <PeoplePanel
        sessionId={info.sessionId}
        participants={participants}
        teacher={teacher && info.moderation}
        narrow={narrow}
        locale={locale}
        tabs={info.visitor ? undefined : tabs}
        boardOpen={teacher && board.open}
        onClose={() => showPanel(null)}
      />
    ) : null;

  // ---- pieces every layout shares ----
  const noticeEl = notice && <Notice {...notice} />;
  const droppedEl = dropped.length > 0 && (
    <ul
      aria-live="polite"
      className={`absolute start-3 z-10 flex max-w-[calc(100%-1.5rem)] flex-col items-start gap-1.5 ${soloView ? "top-20" : "top-3"}`}
    >
      {dropped.map((d) => (
        <li
          key={d.identity}
          className="inline-flex items-center gap-2 rounded-pill bg-room-raised px-3 py-1.5 text-sm text-room-ink shadow-[0_8px_24px_rgba(0,0,0,.35)]"
        >
          <Unplug aria-hidden size={16} className="shrink-0 text-room-cinnamon" />
          {t("stage.dropped", { name: d.name })}
        </li>
      ))}
    </ul>
  );
  const reactionsEl = (
    <>
      <ReactionStream
        shown={reactions.shown}
        className={`start-3 ${soloView ? "bottom-32" : "bottom-3"}`}
      />
      {reacting && (
        <div
          className={`absolute inset-x-0 z-20 flex justify-center ${soloView ? "bottom-28" : "bottom-3"}`}
        >
          <ReactionTray onReact={reactions.react} />
        </div>
      )}
    </>
  );
  // On a phone the board's corner button opens it full screen.
  const fullButton = narrow && boardShown && (
    <button
      type="button"
      aria-label={t("stage.boardFull")}
      title={t("stage.boardFull")}
      onClick={() => setBoardFull(true)}
      className="absolute end-2 bottom-2 z-10 grid size-11 place-items-center rounded-[12px] bg-navy/90 text-white shadow-[0_4px_12px_rgba(27,37,64,.3)]"
    >
      <Maximize aria-hidden size={20} />
    </button>
  );
  /** The big spot: the board (its bar in `bar`), a screen, the presenting card or a person. */
  const spot = (bar?: BarSlots) =>
    boardShown ? (
      board.render(bar)
    ) : presenting && !shareShown ? (
      presentingCard
    ) : shareShown && main === shareShown ? (
      <ShareView trackRef={shareShown} below={shareBelow(shareShown)} />
    ) : main ? (
      tile(main)
    ) : (
      <Alone text={teacher ? t("stage.aloneTeacher") : t("stage.aloneLearner")} />
    );
  /** The video view: everyone equal, the big spot with the others beside it, or one person alone. */
  const videoStage = gridView ? (
    narrow ? (
      <ul
        aria-label={t("stage.faces")}
        // One or two people stacked, more in two columns, the odd one out across the top.
        className={`grid size-full gap-2 ${gridCount > 2 ? "grid-cols-2" : "grid-cols-1"}`}
        style={{
          gridTemplateRows: `repeat(${gridCount > 2 ? Math.ceil(gridCount / 2) : gridCount}, minmax(0, 1fr))`,
        }}
      >
        {faces.map((tr, i) =>
          face(tr, i === 0 && gridCount > 2 && gridCount % 2 ? "col-span-2" : "", true),
        )}
        {plus()}
      </ul>
    ) : (
      <ul
        ref={grid}
        aria-label={t("stage.faces")}
        className="flex size-full flex-wrap content-center justify-center gap-3"
      >
        {faces.map((tr) => (
          <li
            key={keyOf(tr)}
            style={gridTileSize(gridSize, gridCount, 12)}
            className="motion-safe:animate-[fade-in_.3s_ease-out]"
          >
            {tile(tr)}
          </li>
        ))}
        {plus("", gridTileSize(gridSize, gridCount, 12))}
      </ul>
    )
  ) : soloView ? (
    <>
      {/* Edge to edge; its tags stay clear of what floats over it. */}
      <div
        className={`absolute inset-0 [&>figure]:rounded-none [&>figure]:border-0 ${
          main ? "" : "p-4 pt-20 pb-28"
        } ${landscapePhone ? "" : "[--tile-top:5rem] max-md:[--tile-bottom:7.5rem]"}`}
      >
        {main ? tile(main, "large", narrow, !landscapePhone) : spot()}
      </div>
      {self && (
        <div
          className={`pointer-events-none absolute ${
            landscapePhone
              ? "inset-0"
              : narrow
                ? "inset-x-2 top-18 bottom-26"
                : "inset-x-4 top-20 bottom-24 @min-[1340px]:bottom-4"
          }`}
        >
          <FloatingFaces
            w={narrow ? 108 : tablet || landscapePhone ? 160 : 288}
            h={narrow ? 144 : tablet || landscapePhone ? 90 : 162}
            faces={[
              { id: "self", corner: locale === "fa" ? "bl" : "br", node: tile(self, "pip", true) },
            ]}
          />
        </div>
      )}
    </>
  ) : (
    <div className="flex size-full gap-2 md:gap-3">
      {faces.length > 0 && (
        <ul
          ref={faceBox}
          aria-label={t("stage.faces")}
          className="flex shrink-0 flex-col items-center justify-center gap-2"
          style={{ width: columnWidth }}
        >
          {faces.map((tr) => (
            <li
              key={keyOf(tr)}
              className="shrink-0 motion-safe:animate-[fade-in_.3s_ease-out]"
              style={{
                height: columnHeight,
                width: narrow ? columnWidth : (columnHeight * 16) / 9,
              }}
            >
              {tile(tr, "small")}
            </li>
          ))}
          {plus("w-full")}
        </ul>
      )}
      <div className="min-h-0 min-w-0 flex-1">
        {narrow && main ? tile(main, "large", true) : spot()}
      </div>
    </div>
  );
  const leaveDialog = leaving && (
    <ConfirmDialog
      title={canEnd ? t("leave.teacherTitle") : t("leave.title")}
      body={canEnd ? t("leave.teacherBody") : t("leave.body")}
      cancel={t("leave.stay")}
      confirm={t("leave.leave")}
      onCancel={() => setLeaving(false)}
      onConfirm={() => {
        setLeaving(false);
        onLeave();
      }}
      other={
        canEnd
          ? {
              label: ending ? t("leave.ending") : t("leave.end"),
              pending: ending,
              onClick: () =>
                startEnding(async () => {
                  // The server closes the room: everyone, Mona too, is disconnected.
                  const result = await endClassAction(info.sessionId);
                  if (!result.ok) setEndFailed(true);
                  setLeaving(false);
                }),
            }
          : undefined
      }
    />
  );
  const floatEl = floatWin && anyShare && (
    <FloatWindow
      win={floatWin}
      preview={anyShare}
      reactions={reactions.shown}
      onReact={reactions.react}
      onStopShare={() => localParticipant.setScreenShareEnabled(false)}
      tracks={[speaker, ...others.filter((tr) => tr !== speaker), self].filter(
        (tr): tr is TrackReferenceOrPlaceholder => !!tr,
      )}
      onBack={() => window.focus()}
      onLeave={() => {
        window.focus();
        setLeaving(true);
      }}
    />
  );

  // A phone turned sideways gives a shared screen its whole height, the controls at its sides.
  if (landscapePhone && shareShown)
    return (
      <div className="fixed inset-0 flex items-center gap-3 bg-room py-4 ps-[max(1rem,env(safe-area-inset-left))] pe-[max(1rem,env(safe-area-inset-right))] text-room-ink rtl:ps-[max(1rem,env(safe-area-inset-right))] rtl:pe-[max(1rem,env(safe-area-inset-left))]">
        <Dock className="shrink-0 flex-col [&_[data-tip]]:hidden">
          {mic}
          {!teacher && handButton}
          {leave}
        </Dock>
        <main id="main" className="h-full min-w-0 flex-1">
          <ShareView trackRef={shareShown} below={shareBelow(shareShown)} side />
        </main>
        <ReactionStream shown={reactions.shown} className="start-3 bottom-3" />
        {noticeEl && <div className="absolute inset-x-3 top-3 z-10">{noticeEl}</div>}
        {leaveDialog}
      </div>
    );

  // ---- phone: the board full screen, upright or (held) sideways ----
  if (boardFull && boardShown && (narrow || landscapePhone)) {
    const sideways = !portrait;
    const exit = () => setBoardFull(false);
    const teacherTile = leadTrack && (
      <div className="h-11 w-16 shrink-0 overflow-hidden rounded-[10px]">
        {tile(leadTrack, "small")}
      </div>
    );
    const controls = (
      <>
        <BarButton icon={Minimize2} label={t("stage.exitFullscreen")} onClick={exit} />
        {!teacher && (
          <span
            role="img"
            aria-label={tb("live.following", { name: board.teacherName })}
            className="grid size-11 place-items-center text-room-teal"
          >
            <Eye aria-hidden size={20} />
          </span>
        )}
        {sig}
        {mic}
        {!teacher && handButton}
        <BarButton
          icon={MessageCircle}
          label={unread ? t("controls.chatUnread", { count: unread }) : t("controls.chat")}
          badge={unread ? n(unread) : undefined}
          onClick={() => {
            exit();
            showPanel("chat");
          }}
        />
      </>
    );
    return (
      <div className="fixed inset-0 overflow-hidden bg-room text-white">
        <div className={`flex size-full bg-navy ${sideways ? "flex-row" : "flex-col"}`}>
          <div className="relative min-h-0 min-w-0 flex-1">
            {/* With bar slots, even empty ones: square corners, full screen. */}
            {board.render({})}
            {noticeEl && <div className="absolute inset-x-3 bottom-3 z-10">{noticeEl}</div>}
          </div>
          {sideways ? (
            <div className="flex w-16 shrink-0 flex-col items-center gap-1 overflow-y-auto py-2 pe-[env(safe-area-inset-right)] ps-[env(safe-area-inset-left)]">
              {teacherTile}
              {others.length > 1 && (
                <p className="text-center text-[11px] text-room-muted">
                  {t("stage.inClass", { count: others.length - 1 })}
                </p>
              )}
              {controls}
            </div>
          ) : (
            <div className="order-first flex shrink-0 items-center gap-1 px-1.5 pt-[max(.25rem,env(safe-area-inset-top))] pb-1">
              {controls}
              <span className="flex-1" />
              {teacherTile}
            </div>
          )}
        </div>
        {leaveDialog}
      </div>
    );
  }

  // ---- a phone held sideways: faces | the big spot | controls ----
  if (landscapePhone)
    return (
      <div className="fixed inset-0 flex bg-room text-room-ink">
        <main
          id="main"
          className={`relative min-h-0 min-w-0 flex-1 py-2 ${boardShown ? "" : "ps-[max(.5rem,env(safe-area-inset-left))] pe-2 rtl:ps-[max(.5rem,env(safe-area-inset-right))]"}`}
        >
          {boardShown
            ? spot({
                lead: (
                  <>
                    {sig}
                    {boardTitle}
                    {viewSwitch}
                  </>
                ),
              })
            : videoStage}
          {/* Faces float over the board from its corners, so it keeps the whole width. */}
          {boardShown && (
            <FloatingFaces
              undo={board.writes}
              faces={faces.map((tr, i) => ({
                id: keyOf(tr),
                corner: (["tr", "br", "bl", "tl"] as const)[i] ?? "bl",
                node: tile(tr, "pip", true),
              }))}
            />
          )}
          {droppedEl}
          {reactionsEl}
          {noticeEl && <div className="absolute inset-x-3 bottom-3 z-10">{noticeEl}</div>}
        </main>
        <div className="flex w-25 shrink-0 flex-wrap content-center-safe items-center justify-center gap-1 overflow-x-clip overflow-y-auto [&_[data-tip]]:hidden bg-navy py-2 pe-[env(safe-area-inset-right)] text-white rtl:pe-0 rtl:ps-[env(safe-area-inset-left)]">
          {!boardShown && viewSwitch}
          {mic}
          {cam}
          {peopleSlot}
          {!teacher && reactButton}
          {moreMenu}
          {leave}
        </div>
        {panelEl && (
          <div className="fixed inset-y-0 end-0 z-30 flex w-90 max-w-full">{panelEl}</div>
        )}
        {leaveDialog}
      </div>
    );

  // ---- phone upright: header, the big spot, faces (or the panel), the bottom bar ----
  if (narrow) {
    const keyboard = typing && panel === "chat";
    const classic = boardShown || phoneShare;
    // One person fills the whole screen: the title and the buttons float over them.
    const over = soloView && !panelEl;
    return (
      <div className="relative flex h-dvh flex-col bg-room text-room-ink">
        <header
          ref={setBarHost}
          aria-label={t("controls.bar")}
          // clip, not hidden: a hover tip at the screen's edge mustn't make the page scroll sideways.
          className={`z-30 shrink-0 overflow-x-clip pt-[env(safe-area-inset-top)] text-white ${boardShown ? "relative bg-navy" : over ? "absolute inset-x-0 top-0" : "relative"}`}
        >
          {!boardShown && (
            <div className="flex items-center justify-between gap-2 px-3 py-2">
              <div className={`min-w-0 rounded-full pe-4 ${over ? "bg-room/80" : ""}`}>
                {callInfo}
              </div>
              {localParticipant.isCameraEnabled && (
                <button
                  type="button"
                  aria-label={t("controls.flip")}
                  title={t("controls.flip")}
                  onClick={() => flip().catch(() => {})}
                  className="grid size-11 shrink-0 place-items-center rounded-full bg-room-raised/90"
                >
                  <SwitchCamera aria-hidden size={20} />
                </button>
              )}
            </div>
          )}
        </header>
        {noticeEl && (
          <div
            className={
              over
                ? "absolute inset-x-3 top-[calc(env(safe-area-inset-top)+4rem)] z-20"
                : "shrink-0 px-3 pt-2"
            }
          >
            {noticeEl}
          </div>
        )}
        {!classic ? (
          <main
            id="main"
            className={`relative flex min-h-0 flex-1 flex-col ${over || panelEl ? "" : "px-2"}`}
          >
            {panelEl ?? videoStage}
            {!panelEl && droppedEl}
            {reactionsEl}
          </main>
        ) : (
          <main id="main" className="flex min-h-0 flex-1 flex-col gap-2 pt-2">
            {(teacher || (phoneShare && !panelEl)) && (
              <ul
                ref={faceBox}
                aria-label={t("stage.faces")}
                className="flex h-16 shrink-0 gap-2 overflow-hidden px-2"
              >
                {faces.map((tr) => face(tr, phoneShare ? "max-w-24 flex-1" : "w-16 shrink-0"))}
                {plus(phoneShare ? "max-w-24 flex-1" : "w-16 shrink-0")}
              </ul>
            )}
            {keyboard && (
              <button
                type="button"
                onClick={() => (document.activeElement as HTMLElement | null)?.blur()}
                className="mx-2 flex h-11 shrink-0 items-center gap-2 rounded-[12px] bg-room-card px-3 text-sm font-semibold"
              >
                <AudioLines aria-hidden size={16} className="text-room-teal" />
                {t("stage.boardStrip", { name: teacherName || info.title })}
              </button>
            )}
            {/* Hidden, not gone, while typing: the board keeps its place and the teacher's undo. */}
            <div
              className={`relative min-h-0 w-full [--share-round:0px] ${keyboard ? "hidden" : ""} ${
                teacher || boardShown || !panelEl
                  ? "flex-1"
                  : "aspect-[16/10] max-h-[45dvh] shrink-0"
              }`}
            >
              {spot(
                boardShown
                  ? {
                      to: barHost,
                      // The network first, then the class's name; Leave alone at the end.
                      lead: (
                        <>
                          {lead}
                          {boardTitle}
                        </>
                      ),
                      trail: (
                        <>
                          {viewSwitch}
                          {leave}
                        </>
                      ),
                    }
                  : undefined,
              )}
              {fullButton}
              {/* Board view: the board fills the screen; the learner's own face and the teacher's float over it, to drag into any corner. */}
              {!teacher && boardShown && (
                <FloatingFaces
                  undo={board.writes}
                  faces={[
                    ...(leadTrack
                      ? [{ id: "lead", corner: "tr" as const, node: tile(leadTrack, "pip", true) }]
                      : []),
                    ...(self
                      ? [{ id: "self", corner: "tl" as const, node: tile(self, "pip", true) }]
                      : []),
                  ]}
                />
              )}
              {droppedEl}
              {reactionsEl}
            </div>
            {panelEl}
          </main>
        )}
        {!keyboard && !boardShown && (
          <footer
            aria-label={t("controls.bar")}
            className={`px-4 pt-2 pb-[max(1rem,env(safe-area-inset-bottom))] text-white ${over ? "absolute inset-x-0 bottom-0 z-20" : "shrink-0"}`}
          >
            {phoneDock}
          </footer>
        )}
        {!keyboard && boardShown && (
          <footer
            aria-label={t("controls.bar")}
            // No hover tips at the screen's bottom edge: they would make the page scroll.
            className="flex shrink-0 items-center justify-around overflow-x-clip bg-navy px-2 [&_[data-tip]]:hidden pt-1 pb-[max(.25rem,env(safe-area-inset-bottom))] text-white"
          >
            {mic}
            {cam}
            {peopleSlot}
            {!teacher && reactButton}
            {moreMenu}
          </footer>
        )}
        {leaveDialog}
      </div>
    );
  }

  // ---- desktop and tablet: the board under its bar, or the call over its round buttons ----
  return (
    <div className="flex h-dvh flex-col bg-room text-room-ink">
      <header
        ref={setBarHost}
        aria-label={t("controls.bar")}
        className="relative z-30 shrink-0 overflow-x-clip"
      />
      {noticeEl && !soloView && <div className="shrink-0 px-3 pt-2">{noticeEl}</div>}
      <main id="main" className="flex min-h-0 flex-1">
        <div
          className={`relative min-h-0 min-w-0 flex-1 ${soloView ? "@container" : boardShown ? "" : "p-4 pb-0"}`}
        >
          {boardShown
            ? spot({
                to: barHost,
                lead: (
                  <>
                    {lead}
                    {boardTitle}
                  </>
                ),
                trail,
              })
            : videoStage}
          {soloView && (
            <>
              <div className="absolute start-4 top-4 z-10 max-w-[calc(100%-2rem)] rounded-full bg-room/80 pe-4">
                {callInfo}
              </div>
              {noticeEl && <div className="absolute inset-x-3 top-18 z-20">{noticeEl}</div>}
              <footer
                aria-label={t("controls.bar")}
                className="absolute inset-x-0 bottom-4 z-20 mx-auto w-fit rounded-full bg-room-card/90 p-2 text-white shadow-[0_12px_32px_rgba(0,0,0,.35)]"
              >
                <Dock>
                  {callSide}
                  {callButtons}
                </Dock>
              </footer>
            </>
          )}
          {/* With the board up the faces float over it, so it keeps the whole width. */}
          {faceColumn && (
            <FloatingFaces
              h={130}
              column
              undo={board.writes}
              faces={faces.map((tr) => ({
                id: keyOf(tr),
                corner: "tr" as const,
                aspect: tr.publication?.dimensions
                  ? tr.publication.dimensions.width / tr.publication.dimensions.height
                  : undefined,
                node: tile(tr, "pip", true),
              }))}
            />
          )}
          {droppedEl}
          {reactionsEl}
        </div>
        {panelEl &&
          (boardShown ? (
            panelEl
          ) : (
            // Beside the call the panel is a card of its own.
            <div
              className={`flex shrink-0 [&>section]:overflow-hidden [&>section]:rounded-[20px] [&>section]:border-0 [&>section]:bg-room-card [&_form]:border-0 [&_header]:border-0 ${soloView ? "p-4" : "pe-4 pt-4"}`}
            >
              {panelEl}
            </div>
          ))}
      </main>
      {!boardShown && !soloView && (
        <footer
          aria-label={t("controls.bar")}
          className="relative z-30 grid h-23 shrink-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-4 px-4 text-white max-lg:h-18 max-lg:gap-2"
        >
          {callInfo}
          <Dock>{callButtons}</Dock>
          {/* The last button stands at the screen's edge: its hover tip grows inwards. */}
          <Dock className="justify-end [&>:last-child_[data-tip]]:inset-x-auto [&>:last-child_[data-tip]]:end-0">
            {callSide}
          </Dock>
        </footer>
      )}
      {floatEl}
      {leaveDialog}
    </div>
  );
}

/** A small drawing of a layout, for the menu that picks it. */
function ViewArt({ view }: { view: View }) {
  const box = "rounded-[3px] bg-room-muted";
  return (
    <span
      aria-hidden="true"
      className="relative flex h-12 w-18 shrink-0 gap-0.75 rounded-lg bg-room p-1"
    >
      {view === "grid" ? (
        <span className="grid flex-1 grid-cols-2 gap-0.75">
          {[1, 2, 3, 4].map((i) => (
            <span key={i} className={box} />
          ))}
        </span>
      ) : (
        <>
          {view === "speaker" && (
            <span className="flex w-3.5 flex-col justify-center gap-0.75">
              {[1, 2, 3].map((i) => (
                <span key={i} className={`h-2.25 ${box}`} />
              ))}
            </span>
          )}
          <span className={`flex-1 ${box}`} />
          {view === "solo" && (
            <span className="absolute end-2 bottom-2 h-2.75 w-4 rounded-[3px] bg-room" />
          )}
        </>
      )}
    </span>
  );
}

/** Hours:minutes since the class started. */
function elapsedText(now: Date, startsAt: Date, locale: Locale) {
  const minutes = Math.max(0, Math.floor((now.getTime() - startsAt.getTime()) / 60_000));
  return `${formatNumber(Math.floor(minutes / 60), locale)}:${formatNumber(minutes % 60, locale).padStart(2, formatNumber(0, locale))}`;
}

type NoticeProps = {
  text: string;
  tone: "info" | "turn" | "hand";
  action?: { label: string; onClick: () => void };
  onDismiss?: () => void;
};

function Notice({ text, tone, action, onDismiss }: NoticeProps) {
  const t = useTranslations("Classroom.notice");
  const Icon = tone === "turn" ? AudioLines : tone === "hand" ? Hand : null;
  return (
    <div
      role="status"
      className={`mx-auto flex w-full max-w-xl flex-wrap items-center gap-2 rounded-[14px] px-3.5 py-2.5 text-sm font-medium shadow-[0_8px_24px_rgba(0,0,0,.35)] ${
        tone === "turn"
          ? "bg-room-teal-soft text-room-teal"
          : tone === "hand"
            ? "bg-room-cinnamon-soft text-room-cinnamon-ink"
            : "bg-room-raised text-room-ink"
      }`}
    >
      {Icon && <Icon aria-hidden size={18} className="shrink-0" />}
      <span className="min-w-0 flex-1">{text}</span>
      {action && (
        <button
          type="button"
          onClick={action.onClick}
          className="min-h-9 shrink-0 rounded-pill bg-room-teal px-3 font-bold text-room"
        >
          {action.label}
        </button>
      )}
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          className="min-h-9 shrink-0 rounded-pill px-2 text-room-muted hover:text-room-ink"
        >
          {t("notNow")}
        </button>
      )}
    </div>
  );
}

/** What you see in the big spot while you present: the shared screen itself would mirror forever. */
function PresentingCard({
  wholeScreen,
  canFloat,
  note,
  onFloat,
  onStop,
}: {
  wholeScreen: boolean;
  canFloat: boolean;
  /** A learner presenting: the teacher can take the permission back. */
  note?: string;
  onFloat: () => void;
  onStop: () => void;
}) {
  const t = useTranslations("Classroom");
  return (
    <div
      role="status"
      className="flex size-full min-h-60 flex-col items-center justify-center gap-5 rounded-[20px] bg-room-card p-6 text-center"
    >
      <span className="grid size-18 place-items-center rounded-full bg-room-teal-soft text-room-teal">
        <ScreenShare aria-hidden size={32} />
      </span>
      <p className="text-xl font-bold">{t("stage.presenting")}</p>
      {wholeScreen && floatSupported() && (
        <p className="max-w-sm text-sm text-room-muted">{t("float.wholeScreen")}</p>
      )}
      {note && <p className="max-w-sm text-sm text-room-muted">{note}</p>}
      <div className="flex flex-wrap justify-center gap-2">
        {canFloat && (
          <button
            type="button"
            onClick={onFloat}
            className="min-h-11 rounded-pill border border-room-teal px-5 font-bold text-room-teal"
          >
            {t("float.open")}
          </button>
        )}
        <button
          type="button"
          onClick={onStop}
          className="min-h-12 rounded-pill bg-room-teal px-6 font-bold text-room"
        >
          {t("controls.stopShare")}
        </button>
      </div>
    </div>
  );
}

function Alone({ text, children }: { text: string; children?: ReactNode }) {
  return (
    <div className="flex size-full min-h-60 flex-col items-center justify-center gap-4 rounded-[20px] border border-dashed border-room-line p-6 text-center text-room-muted">
      {children}
      <p className="max-w-sm">{text}</p>
    </div>
  );
}

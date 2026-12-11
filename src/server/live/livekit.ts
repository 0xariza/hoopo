import "server-only";
import { AccessToken, RoomServiceClient, TrackSource, WebhookReceiver } from "livekit-server-sdk";
import { roomName, type RoomInfo } from "./room";

/**
 * LiveKit settings. `LIVEKIT_URL` is what browsers connect to (wss://lk.hoopo.ir);
 * `LIVEKIT_HTTP` is how this server reaches LiveKit's API (loopback in production).
 */
function config() {
  const url = process.env.LIVEKIT_URL;
  const apiKey = process.env.LIVEKIT_API_KEY;
  const apiSecret = process.env.LIVEKIT_API_SECRET;
  if (!url || !apiKey || !apiSecret) throw new Error("LIVEKIT_URL and its API key are not set");
  const http = process.env.LIVEKIT_HTTP ?? url.replace(/^ws/, "http");
  return { url, http, apiKey, apiSecret };
}

const roomService = () => {
  const { http, apiKey, apiSecret } = config();
  return new RoomServiceClient(http, apiKey, apiSecret);
};

/** Guests (share link, no login) in one room at a time: the link can travel, so it can't fill the room. */
export const MAX_GUESTS = 3;

/** Places beyond the class's own: Mona, one spare for a reconnecting device, and the guests. */
const SPARE_PLACES = 2 + MAX_GUESTS;

/** What someone may publish: camera and microphone, and their screen when `screen` (Mona always). */
const sources = (screen: boolean) =>
  screen
    ? [
        TrackSource.CAMERA,
        TrackSource.MICROPHONE,
        TrackSource.SCREEN_SHARE,
        TrackSource.SCREEN_SHARE_AUDIO,
      ]
    : [TrackSource.CAMERA, TrackSource.MICROPHONE];

/**
 * A join token for one person (PLAN §1 join flow). Learners may publish camera and microphone
 * (their screen only while Mona allows it, see `setScreenShare`); Mona may also share her screen
 * and moderate. Everyone may set their own attributes (raise hand).
 * A guest (share link, no login) is a learner with a `guest` attribute, so the room can say so.
 */
export async function joinToken(
  userId: string,
  info: Pick<RoomInfo, "room" | "name" | "role" | "closesAt"> & { guest?: boolean },
  now = new Date(),
) {
  const { apiKey, apiSecret } = config();
  const token = new AccessToken(apiKey, apiSecret, {
    identity: userId,
    name: info.name,
    attributes: info.guest ? { role: info.role, guest: "1" } : { role: info.role },
    ttl: Math.max(60, Math.round((info.closesAt.getTime() - now.getTime()) / 1000)),
  });
  token.addGrant({
    room: info.room,
    roomJoin: true,
    canSubscribe: true,
    canPublish: true,
    canPublishData: true,
    canUpdateOwnMetadata: true,
    canPublishSources: sources(info.role === "teacher"),
    roomAdmin: info.role === "teacher",
  });
  return token.toJwt();
}

/** Creates the room if it doesn't exist yet (idempotent), sized for its learners. */
export async function ensureRoom(room: string, capacity: number) {
  await roomService().createRoom({
    name: room,
    maxParticipants: capacity + SPARE_PLACES,
    emptyTimeout: 600,
  });
}

/** Checks a webhook's signature and returns its event; throws when the signature is wrong. */
export function receiveWebhook(body: string, authorization: string | undefined) {
  const { apiKey, apiSecret } = config();
  return new WebhookReceiver(apiKey, apiSecret).receive(body, authorization);
}

/** Closes a session's room: everyone in it is disconnected (the teacher ended the class). */
export async function closeRoom(sessionId: string) {
  try {
    await roomService().deleteRoom(roomName(sessionId));
  } catch (error) {
    // Nobody was in it, so there is no room to close.
    if ((error as { status?: number }).status !== 404) throw error;
  }
}

/** How many guests are in a room now (0 when the room isn't open yet). */
export async function guestCount(room: string) {
  try {
    const list = await roomService().listParticipants(room);
    return list.filter((p) => p.attributes.guest === "1").length;
  } catch (error) {
    if ((error as { status?: number }).status === 404) return 0;
    throw error;
  }
}

export const liveKitUrl = () => config().url;

export const muteTrack = (sessionId: string, identity: string, trackSid: string) =>
  roomService().mutePublishedTrack(roomName(sessionId), identity, trackSid, true);

export async function removeFromRoom(sessionId: string, identity: string) {
  try {
    await roomService().removeParticipant(roomName(sessionId), identity);
  } catch (error) {
    // Already gone (left or dropped): the removal record still keeps them out.
    if ((error as { status?: number }).status !== 404) throw error;
  }
}

export const setAttributes = (
  sessionId: string,
  identity: string,
  attributes: Record<string, string>,
) => roomService().updateParticipant(roomName(sessionId), identity, { attributes });

/**
 * Lets a learner share their screen, or takes it back (LiveKit then stops their share). The
 * `share` attribute tells the room. A permission update replaces the whole set, so the token's
 * other rights are sent again.
 */
export const setScreenShare = (sessionId: string, identity: string, on: boolean) =>
  roomService().updateParticipant(roomName(sessionId), identity, {
    attributes: { share: on ? "1" : "" },
    permission: {
      canSubscribe: true,
      canPublish: true,
      canPublishData: true,
      canUpdateMetadata: true,
      canPublishSources: sources(on),
    },
  });

/** Who is in the room now, with their live microphone and camera tracks, the turn and the screen. */
export async function roomParticipants(sessionId: string) {
  const list = await roomService().listParticipants(roomName(sessionId));
  const live = (p: (typeof list)[number], source: TrackSource) =>
    p.tracks.find((t) => t.source === source && !t.muted)?.sid ?? null;
  return list.map((p) => ({
    identity: p.identity,
    role: p.attributes.role,
    turn: p.attributes.turn === "1",
    share: p.attributes.share === "1",
    micSid: live(p, TrackSource.MICROPHONE),
    cameraSid: live(p, TrackSource.CAMERA),
  }));
}

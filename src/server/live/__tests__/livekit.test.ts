import { RoomServiceClient, TokenVerifier, TrackSource } from "livekit-server-sdk";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { joinToken, setScreenShare } from "../livekit";
import type { RoomInfo } from "../room";

beforeAll(() => {
  process.env.LIVEKIT_URL = "ws://localhost:7880";
  process.env.LIVEKIT_API_KEY = "devkey";
  process.env.LIVEKIT_API_SECRET = "secret-secret-secret-secret-secret";
});

const now = new Date("2026-10-24T04:40:00Z");
const info = (role: RoomInfo["role"]): RoomInfo => ({
  sessionId: "s1",
  classId: "c1",
  room: "s_s1",
  role,
  teacherUserId: "u1",
  name: role === "teacher" ? "Mona" : "سارا",
  nameFa: "صبح A2",
  nameEn: null,
  level: "A2",
  kind: "class",
  capacity: 3,
  startsAt: now,
  endsAt: new Date(now.getTime() + 90 * 60_000),
  closesAt: new Date(now.getTime() + 90 * 60_000),
});

const verify = async (jwt: string) =>
  new TokenVerifier("devkey", "secret-secret-secret-secret-secret").verify(jwt);

describe("joinToken", () => {
  it("lets learners publish camera and microphone only, until the room closes", async () => {
    const claims = await verify(await joinToken("user-1", info("student"), now));
    expect(claims.sub).toBe("user-1");
    expect(claims.name).toBe("سارا");
    expect(claims.attributes).toEqual({ role: "student" });
    expect(claims.video).toMatchObject({
      room: "s_s1",
      roomJoin: true,
      canUpdateOwnMetadata: true,
      roomAdmin: false,
    });
    expect(claims.video?.canPublishSources).toEqual(["camera", "microphone"]);
    expect(claims.exp! - claims.nbf!).toBeGreaterThanOrEqual(90 * 60);
  });

  it("marks a guest, who publishes like a learner", async () => {
    const claims = await verify(
      await joinToken("guest_x", { ...info("student"), guest: true }, now),
    );
    expect(claims.attributes).toEqual({ role: "student", guest: "1" });
    expect(claims.video?.roomAdmin).toBe(false);
    expect(claims.video?.canPublishSources).toEqual(["camera", "microphone"]);
  });

  it("gives Mona screen sharing and moderation", async () => {
    const claims = await verify(await joinToken("user-2", info("teacher"), now));
    expect(claims.attributes).toEqual({ role: "teacher" });
    expect(claims.video?.roomAdmin).toBe(true);
    expect(claims.video?.canPublishSources).toContain("screen_share");
  });
});

describe("setScreenShare", () => {
  it("adds the screen to a learner's rights and takes it back, keeping the rest", async () => {
    const update = vi
      .spyOn(RoomServiceClient.prototype, "updateParticipant")
      .mockResolvedValue({} as never);
    await setScreenShare("s1", "user-1", true);
    await setScreenShare("s1", "user-1", false);
    const keep = {
      canSubscribe: true,
      canPublish: true,
      canPublishData: true,
      canUpdateMetadata: true,
    };
    expect(update).toHaveBeenNthCalledWith(1, "s_s1", "user-1", {
      attributes: { share: "1" },
      permission: {
        ...keep,
        canPublishSources: [
          TrackSource.CAMERA,
          TrackSource.MICROPHONE,
          TrackSource.SCREEN_SHARE,
          TrackSource.SCREEN_SHARE_AUDIO,
        ],
      },
    });
    expect(update).toHaveBeenNthCalledWith(2, "s_s1", "user-1", {
      attributes: { share: "" },
      permission: { ...keep, canPublishSources: [TrackSource.CAMERA, TrackSource.MICROPHONE] },
    });
    update.mockRestore();
  });
});

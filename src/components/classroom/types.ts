import type { Visitor } from "@/server/live/level-check";
import type { BoardDoc } from "@/lib/board/scene";
import type { RoomRole } from "@/server/live/room";

/** What the classroom pages hand the client: one session's room, already allowed. */
export type ClassroomInfo = {
  sessionId: string;
  role: RoomRole;
  /** Class name and level, in the page's language. */
  title: string;
  /** "18:00–19:30 · Tehran time". */
  when: string;
  startsAt: Date;
  endsAt: Date;
  /** Where "back" and leaving go: the dashboard, Mona's class page, or the site (a visitor). */
  backHref: string;
  backLabel: string;
  /** Mona's mute/remove/turn controls. Off in a 1:1 level check. */
  moderation: boolean;
  /** A guest from a class's share link: no account, types their name before joining. */
  guest?: boolean;
  /** Mona's side of a level check: who she is talking to, in place of the people list. */
  visitor?: Visitor;
  /** A class session's board (none in a level check): who holds it, and for the teacher, its last save. */
  board?: { teacherIdentity: string; doc: BoardDoc | null };
};

/** What the person chose on the pre-join screen. */
export type JoinChoices = {
  audio: boolean;
  video: boolean;
  audioDeviceId?: string;
  videoDeviceId?: string;
  audioOutputId?: string;
  /** Weak network: receive audio only, send no video. */
  audioOnly: boolean;
  /** A guest's name, typed on the pre-join. */
  name?: string;
};

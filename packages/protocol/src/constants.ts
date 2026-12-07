/** Plain constants, importable without pulling Zod into the browser bundle. */
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // no I or O
export const ROOM_CODE_LENGTH = 4;
export const MAX_NAME_LENGTH = 20;

/** Emoji people can send to the table. */
export const REACTIONS = ['👍', '😂', '😮', '😬', '🎉', '🔥', '😭', '🤔'] as const;
export type Reaction = (typeof REACTIONS)[number];

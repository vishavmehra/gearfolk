// Request and response types shared by the client and the server (contract C-API).
// Skeleton: the race-core lane replaces this with the full contract (challenge, race start/finish, score card, board).

/** A UTC calendar day, `YYYY-MM-DD`. */
export type DayKey = string;

export interface InitResponse {
  today: DayKey;
}

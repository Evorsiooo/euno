/** How likes and busy hours change the odds of a song being picked. Pure. */
import type { TrackSelectionContext, TrackSelector } from "../../core";

export interface Votes {
  readonly likes: number;
  readonly dislikes: number;
}

export interface Weighting {
  /** 0 to 1: how much likes count. */
  readonly strength: number;
  /** A song's score is read as if this many even votes came first, so one vote does not decide. */
  readonly doubtVotes: number;
  /** 0 when this hour is no busier than usual, 1 when it is at least twice as busy. */
  readonly busyness: number;
  /** How much more likes count in a fully busy hour; 1 doubles them. */
  readonly busyBoost: number;
}

/** Twice as often at most, and never fully silenced by votes: the selector keeps its own smallest weight. */
export function voteFactor(votes: Votes | undefined, weighting: Weighting): number {
  if (votes === undefined) return 1;
  const total = votes.likes + votes.dislikes;
  if (total === 0) return 1;
  const score = (votes.likes - votes.dislikes) / (total + weighting.doubtVotes);
  const strength = Math.min(1, weighting.strength * (1 + weighting.busyBoost * weighting.busyness));
  return 1 + strength * score;
}

/** How far above the usual audience this hour is, from 0 to 1. */
export function busynessOf(thisHour: number, usual: number): number {
  return usual <= 0 ? 0 : Math.min(1, Math.max(0, thisHour / usual - 1));
}

export function weighted(selector: TrackSelector, scores: ReadonlyMap<string, Votes>, weighting: Weighting): TrackSelector {
  return {
    id: `${selector.id}+likes`,
    selectNextTrack: (context: TrackSelectionContext) =>
      selector.selectNextTrack({
        ...context,
        candidates: context.candidates.map((track) => (track.isJingle ? track : { ...track, weight: track.weight * voteFactor(scores.get(track.trackId), weighting) })),
      }),
  };
}

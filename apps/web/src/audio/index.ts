/** 全遊戲共用的一個音效播放器和它的設定。 */
import { useSyncExternalStore } from 'react';
import { cuesFor, quietCues } from './cues';
import { createSoundPlayer } from './player';
import type { CueName } from './recipes';
import { loadSound, saveSound, type SoundSettings } from './settings';
import type { GameEvent } from '@sti/rules';
import type { Show } from '../game/shows';

const player = createSoundPlayer();
let current: SoundSettings = loadSound();
player.setSettings(current);
const listeners = new Set<() => void>();

export const sound = {
  play: (cue: CueName, delayMs = 0) => player.play(cue, delayMs),
  playShow(show: Show, fast: boolean) {
    for (const { cue, at } of cuesFor(show, fast)) player.play(cue, at);
  },
  playQuiet(events: readonly GameEvent[], hasShow: boolean) {
    for (const { cue, at } of quietCues(events, hasShow)) player.play(cue, at);
  },
  unlock: () => player.unlock(),
  startMusic: () => player.startMusic(),
  stopMusic: () => player.stopMusic(),
  setTension: (push: number) => player.setTension(push),
  get: () => current,
  set(next: SoundSettings) {
    current = next;
    player.setSettings(next);
    saveSound(next);
    for (const listener of listeners) listener();
  },
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};

export const useSoundSettings = (): SoundSettings =>
  useSyncExternalStore(sound.subscribe, sound.get);

import { Droplet, Zap } from 'lucide-react';
import type { MeterType } from '../api/types';

export const meterIcons = { water: Droplet, electricity: Zap };

const colours: Record<MeterType, string> = {
  water: 'fill-water text-water',
  electricity: 'fill-power text-power',
};

/** A small blue droplet or yellow lightning bolt, next to the word it stands for. */
export function MeterIcon({ type }: { type: MeterType }) {
  const Icon = meterIcons[type];
  return <Icon aria-hidden className={`inline size-4 align-text-bottom ${colours[type]}`} />;
}

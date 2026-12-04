import AsyncStorage from '@react-native-async-storage/async-storage';
import {makeAutoObservable, runInAction} from 'mobx';

import {modelStore} from '../../store';
import {ModelOrigin, ModelType} from '../../utils/types';
import type {Model} from '../../utils/types';

/**
 * SRK Local AI — Smart model switch.
 * Before each message, picks the right downloaded model:
 *   - photo attached        → a vision model
 *   - hard question         → the "Smart" model (bigger, better reasoning)
 *   - quick / simple message → the "Fast" model (smaller, instant replies)
 * Only switches when needed, so a conversation stays on one model unless the
 * kind of question changes.
 */
const KEY = 'srk.smartModel.v1';

const HARD_WORDS = [
  'explain',
  'why',
  'how does',
  'how do',
  'compare',
  'difference',
  'differentiate',
  'manage',
  'management',
  'treatment',
  'treat',
  'differential',
  'diagnos',
  'pathophysiology',
  'mechanism',
  'classify',
  'classification',
  'discuss',
  'describe',
  'write',
  'essay',
  'long answer',
  'plan',
  'analy',
  'summar',
  'thesis',
  'statistic',
  'calculate',
  'solve',
  'code',
  'program',
  'translate',
  'viva',
  'mcq',
  'case',
  'step by step',
  'pros and cons',
  'evaluate',
  'critically',
  'investigation',
  'complication',
  'operation note',
  'discharge summary',
  'case sheet',
  'document:',
  'text scanned from a photo',
];

export type Route = 'fast' | 'smart' | 'vision';

export function classifyMessage(
  text: string,
  hasImages: boolean,
  usingPal: boolean,
): Route {
  if (hasImages) {
    return 'vision';
  }
  const t = text.toLowerCase();
  const words = t.split(/\s+/).filter(Boolean).length;
  if (usingPal || words >= 25 || t.length > 160) {
    return 'smart';
  }
  if (HARD_WORDS.some(w => t.includes(w))) {
    return 'smart';
  }
  return 'fast';
}

class SmartModelStore {
  enabled = false;
  fastModelId: string | null = null; // null = automatic (smallest)
  smartModelId: string | null = null; // null = automatic (largest)
  lastSwitch: string | null = null;

  constructor() {
    makeAutoObservable(this);
    AsyncStorage?.getItem?.(KEY)?.then(raw => {
      if (raw) {
        const v = JSON.parse(raw);
        runInAction(() => {
          this.enabled = !!v.enabled;
          this.fastModelId = v.fastModelId ?? null;
          this.smartModelId = v.smartModelId ?? null;
        });
      }
    });
  }

  private persist() {
    AsyncStorage?.setItem?.(
      KEY,
      JSON.stringify({
        enabled: this.enabled,
        fastModelId: this.fastModelId,
        smartModelId: this.smartModelId,
      }),
    );
  }

  setEnabled(v: boolean) {
    this.enabled = v;
    this.persist();
  }
  setFast(id: string | null) {
    this.fastModelId = id;
    this.persist();
  }
  setSmart(id: string | null) {
    this.smartModelId = id;
    this.persist();
  }

  get localModels(): Model[] {
    return modelStore.models
      .filter(m => m.isDownloaded && m.origin !== ModelOrigin.REMOTE)
      .slice()
      .sort((a, b) => (a.size ?? 0) - (b.size ?? 0));
  }

  get textModels(): Model[] {
    return this.localModels.filter(
      m =>
        m.modelType !== ModelType.PROJECTION && m.modelType !== ModelType.DRAFT,
    );
  }

  get fastModel(): Model | undefined {
    const list = this.textModels;
    return list.find(m => m.id === this.fastModelId) ?? list[0];
  }

  get smartModel(): Model | undefined {
    const list = this.textModels;
    return list.find(m => m.id === this.smartModelId) ?? list[list.length - 1];
  }

  get visionModel(): Model | undefined {
    const vision = this.textModels.filter(
      m => m.supportsMultimodal && modelStore.getModelVisionPreference(m),
    );
    const smart = this.smartModel;
    if (smart && vision.some(m => m.id === smart.id)) {
      return smart;
    }
    return vision[vision.length - 1];
  }

  pick(route: Route): Model | undefined {
    if (route === 'vision') {
      return this.visionModel ?? this.smartModel;
    }
    return route === 'smart' ? this.smartModel : this.fastModel;
  }

  setLastSwitch(msg: string | null) {
    this.lastSwitch = msg;
  }
}

export const smartModelStore = new SmartModelStore();

/**
 * Called right before a message is sent. Loads a better-suited model when
 * Smart switch is on. Never throws: on any problem the current model is kept.
 */
export async function routeBeforeSend(
  text: string,
  imageUris: string[] | undefined,
  pal: {defaultModel?: unknown} | undefined,
): Promise<void> {
  try {
    if (!smartModelStore.enabled || modelStore.isContextLoading) {
      return;
    }
    if (pal?.defaultModel) {
      return; // The Pal has its own model — respect it.
    }
    const active = modelStore.activeModel;
    if (active && active.origin === ModelOrigin.REMOTE) {
      return;
    }
    if (smartModelStore.textModels.length < 2) {
      return;
    }
    const route = classifyMessage(text, !!imageUris?.length, !!pal);
    const target = smartModelStore.pick(route);
    if (!target || target.id === active?.id) {
      return;
    }
    // Keep a capable model: don't drop from smart to fast in the middle of a
    // follow-up that is short only because it refers to the previous answer.
    if (
      route === 'fast' &&
      active &&
      active.id === smartModelStore.smartModel?.id &&
      /^(and|also|what about|more|continue|ok|why|then)\b/i.test(text.trim())
    ) {
      return;
    }
    smartModelStore.setLastSwitch(`Switching to ${target.name}…`);
    await modelStore.selectModel(target);
  } catch (e) {
    console.warn('SRK smart switch failed, keeping current model', e);
  } finally {
    smartModelStore.setLastSwitch(null);
  }
}

/**
 * Hot citizen data, stored as Structure of Arrays (one typed array per field).
 * Index = citizen id. Ids are never reused: the dead keep their slot, marked
 * not alive, so family links and history stay valid forever.
 *
 * Cold data (names, history) lives in `CitizenCold` objects, read on inspect.
 */

export const TRAIT_COUNT = 7;
export const enum Trait {
  Openness = 0,
  Conscientiousness = 1,
  Extraversion = 2,
  Agreeableness = 3,
  Stability = 4,
  Ambition = 5,
  RiskAppetite = 6,
}
export const TRAIT_NAMES = ["openness", "conscientiousness", "extraversion", "agreeableness", "stability", "ambition", "riskAppetite"] as const;

export const NEED_COUNT = 10;
export const enum Need {
  Food = 0,
  Shelter = 1,
  Safety = 2,
  Health = 3,
  Financial = 4,
  Social = 5,
  Intimacy = 6,
  Family = 7,
  Esteem = 8,
  Fulfilment = 9,
}
export const NEED_NAMES = ["food", "shelter", "safety", "health", "financial", "social", "intimacy", "family", "esteem", "fulfilment"] as const;

export const NONE = -1;

export const enum Occ {
  None = -1,
  Retired = -2,
  Farmer = 0,
  Builder = 1,
  Teacher = 2,
  Healer = 3,
  Trader = 4,
  Labourer = 5,
}
export const OCCUPATIONS = ["farmer", "builder", "teacher", "healer", "trader", "labourer"] as const;
export const OCC_COUNT = 6;

export const enum Edu {
  None = 0,
  Primary = 1,
  Secondary = 2,
}
export const EDU_NAMES = ["no schooling", "primary", "secondary"] as const;

export interface Memory {
  tag: string;
  strength: number; // 0..1, fades over time
  tick: number;
  eventId?: number;
}

export interface CitizenCold {
  givenName: string;
  familyName: string;
  history: number[]; // event ids
  memories: Memory[];
  children: number[];
  /** 0 = attracted to the other sex, 1 = same sex, 2 = both. */
  orientation: 0 | 1 | 2;
  /** Compatibility with current partner, 0..1. */
  partnerCompat: number;
  deathTick?: number;
  causeOfDeath?: string;
}

export class CitizenStore {
  capacity: number;
  count = 0;

  alive!: Uint8Array;
  cityId!: Int16Array;
  birthTick!: Int32Array;
  sex!: Uint8Array;
  health!: Float32Array;
  mood!: Float32Array;
  aptitude!: Float32Array;
  education!: Uint8Array;
  /** 1 while enrolled in school. */
  inSchool!: Uint8Array;
  /** Consecutive months without enough food. */
  hungerMonths!: Uint8Array;
  occupation!: Int16Array;
  householdId!: Int32Array;
  motherId!: Int32Array;
  fatherId!: Int32Array;
  partnerId!: Int32Array;
  /** Whole cents, stored in a Float64Array so it holds exact integers up to 2^53. */
  wealthCents!: Float64Array;
  traits!: Float32Array; // count * TRAIT_COUNT
  needs!: Float32Array; // count * NEED_COUNT

  cold: CitizenCold[] = [];

  constructor(initialCapacity = 1024) {
    this.capacity = initialCapacity;
    this.allocate(initialCapacity);
  }

  private allocate(cap: number): void {
    const grow = <T extends { length: number; set(a: ArrayLike<number>): void }>(
      old: T | undefined,
      ctor: new (n: number) => T,
      n: number,
    ): T => {
      const next = new ctor(n);
      if (old) next.set(old as unknown as ArrayLike<number>);
      return next;
    };
    this.alive = grow(this.alive, Uint8Array, cap);
    this.cityId = grow(this.cityId, Int16Array, cap);
    this.birthTick = grow(this.birthTick, Int32Array, cap);
    this.sex = grow(this.sex, Uint8Array, cap);
    this.health = grow(this.health, Float32Array, cap);
    this.mood = grow(this.mood, Float32Array, cap);
    this.aptitude = grow(this.aptitude, Float32Array, cap);
    this.education = grow(this.education, Uint8Array, cap);
    this.inSchool = grow(this.inSchool, Uint8Array, cap);
    this.hungerMonths = grow(this.hungerMonths, Uint8Array, cap);
    this.occupation = grow(this.occupation, Int16Array, cap);
    this.householdId = grow(this.householdId, Int32Array, cap);
    this.motherId = grow(this.motherId, Int32Array, cap);
    this.fatherId = grow(this.fatherId, Int32Array, cap);
    this.partnerId = grow(this.partnerId, Int32Array, cap);
    this.wealthCents = grow(this.wealthCents, Float64Array, cap);
    this.traits = grow(this.traits, Float32Array, cap * TRAIT_COUNT);
    this.needs = grow(this.needs, Float32Array, cap * NEED_COUNT);
    this.capacity = cap;
  }

  /** Add a citizen and return their permanent id. */
  add(init: {
    cityId: number;
    birthTick: number;
    sex: 0 | 1;
    givenName: string;
    familyName: string;
    motherId?: number;
    fatherId?: number;
  }): number {
    if (this.count >= this.capacity) this.allocate(this.capacity * 2);
    const id = this.count++;
    this.alive[id] = 1;
    this.cityId[id] = init.cityId;
    this.birthTick[id] = init.birthTick;
    this.sex[id] = init.sex;
    this.health[id] = 1;
    this.mood[id] = 0;
    this.occupation[id] = NONE;
    this.householdId[id] = NONE;
    this.motherId[id] = init.motherId ?? NONE;
    this.fatherId[id] = init.fatherId ?? NONE;
    this.partnerId[id] = NONE;
    for (let n = 0; n < NEED_COUNT; n++) this.needs[id * NEED_COUNT + n] = 0.7;
    this.cold[id] = { givenName: init.givenName, familyName: init.familyName, history: [], memories: [], children: [], orientation: 0, partnerCompat: 0 };
    return id;
  }

  trait(id: number, t: Trait): number {
    return this.traits[id * TRAIT_COUNT + t] as number;
  }

  setTrait(id: number, t: Trait, v: number): void {
    this.traits[id * TRAIT_COUNT + t] = v;
  }

  need(id: number, n: Need): number {
    return this.needs[id * NEED_COUNT + n] as number;
  }

  setNeed(id: number, n: Need, v: number): void {
    this.needs[id * NEED_COUNT + n] = v < 0 ? 0 : v > 1 ? 1 : v;
  }

  livingCount(): number {
    let n = 0;
    for (let i = 0; i < this.count; i++) n += this.alive[i] as number;
    return n;
  }

  /** Raw hot arrays trimmed to `count`, for hashing and saves. */
  hotArrays(): ArrayBufferView[] {
    const c = this.count;
    return [
      this.alive.subarray(0, c),
      this.cityId.subarray(0, c),
      this.birthTick.subarray(0, c),
      this.sex.subarray(0, c),
      this.health.subarray(0, c),
      this.mood.subarray(0, c),
      this.aptitude.subarray(0, c),
      this.education.subarray(0, c),
      this.inSchool.subarray(0, c),
      this.hungerMonths.subarray(0, c),
      this.occupation.subarray(0, c),
      this.householdId.subarray(0, c),
      this.motherId.subarray(0, c),
      this.fatherId.subarray(0, c),
      this.partnerId.subarray(0, c),
      this.wealthCents.subarray(0, c),
      this.traits.subarray(0, c * TRAIT_COUNT),
      this.needs.subarray(0, c * NEED_COUNT),
    ];
  }
}

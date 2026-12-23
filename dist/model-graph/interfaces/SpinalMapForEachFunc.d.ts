import type { Model } from '../../index';
/**
 * @type SpinalMapForEachFunc
 * @template T
 */
export type SpinalMapForEachFunc<T extends Model> = (value: T, key: string) => void;

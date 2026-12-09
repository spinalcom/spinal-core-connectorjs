import type { Model } from '../Models/Model';
export type SpinalFilterFunction<T extends Model = Model> = (item: T) => boolean;

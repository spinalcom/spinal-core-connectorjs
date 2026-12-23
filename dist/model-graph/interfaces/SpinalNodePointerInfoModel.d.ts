import type { Model, Str } from '../../index';
/**
 * @interface SpinalNodePointerInfoModel
 * @extends {Model}
 */
export interface SpinalNodePointerInfoModel extends Model {
    pointedId?: Str;
    pointedType?: Str;
}

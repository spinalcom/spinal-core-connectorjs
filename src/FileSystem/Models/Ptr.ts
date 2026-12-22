/*
 * Copyright 2022 SpinalCom - www.spinalcom.com
 *
 * This file is part of SpinalCore.
 *
 * Please read all of the following terms and conditions
 * of the Free Software license Agreement ("Agreement")
 * carefully.
 *
 * This Agreement is a legally binding contract between
 * the Licensee (as defined below) and SpinalCom that
 * sets forth the terms and conditions that govern your
 * use of the Program. By installing and/or using the
 * Program, you agree to abide by all the terms and
 * conditions stated or referenced herein.
 *
 * If you do not agree to abide by these terms and
 * conditions, do not demonstrate your acceptance and do
 * not install or use the Program.
 * You should have received a copy of the license along
 * with this file. If not, see
 * <http://resources.spinalcom.com/licenses.pdf>.
 */

import type { IFsData } from '../../interfaces/IFsData';
import type { SpinalLoadCallBack } from '../../interfaces/SpinalLoadCallBack';
import { Model } from '../../Models/Model';
import { ModelProcessManager } from '../../ModelProcessManager';
import { FileSystem } from '../FileSystem';

/**
 * @export
 * @class Ptr
 * @extends {Model}
 * @template T
 */
export class Ptr<T extends Model = any> extends Model {
  /**
   * @static
   * @type {string}
   * @memberof Ptr
   */
  public static _constructorName: string = 'Ptr';

  /**
   * @type {{ model?: T; value?: any }}
   * @memberof Ptr
   */
  public data: { model?: T; value?: any } = {};

  /**
   * Creates an instance of Ptr.
   * @param {*} [model]
   * @memberof Ptr
   */
  public constructor(model?: any) {
    super();
    this._set(model);
  }

  /**
   * @return {*}  {Promise<T>}
   * @memberof Ptr
   */
  public load(): Promise<T>;
  /**
   * @param {SpinalLoadCallBack<T>} callback
   * @memberof Ptr
   */
  public load(callback: SpinalLoadCallBack<T>): void;
  /**
   * @param {SpinalLoadCallBack<T>} [callback]
   * @return {*}  {Promise<T>}
   * @memberof Ptr
   */
  public load(callback?: SpinalLoadCallBack<T>): Promise<T> {
    if (this.data.model != null) {
      if (typeof callback === 'function') {
        callback(this.data.model, false);
      } else {
        return Promise.resolve(this.data.model);
      }
    } else {
      if (this.data.value === 0)
        console.error(`Ptr ${this._server_id} load with value 0.`);
      if (typeof callback === 'function') {
        FileSystem.get_inst()?.load_ptr(this.data.value, callback);
      } else {
        return FileSystem.get_inst()?.load_ptr(this.data.value);
      }
    }
  }

  /**
   * @param {IFsData} out
   * @memberof Ptr
   */
  public _get_fs_data(out: IFsData): void {
    FileSystem.set_server_id_if_necessary(out, this);
    if (this.data.model != null) {
      if (!FileSystem._register(out, this.data.model)) {
        // the batch is full : the pointer is written in the next one
        out.later.push(this);
        return;
      }
      if (out.w) out.w.ptr(this._server_id, this.data.model._server_id);
      else out.mod += `C ${this._server_id} ${this.data.model._server_id} `;

      this.data.value = this.data.model._server_id;
      if (this.data.model._server_id & 3) {
        // several pointers may wait for the same model (bug hunt 2026-12-19, round 12)
        const tmp = this.data.model._server_id;
        const waiting = FileSystem._ptr_to_update[tmp];
        if (waiting === undefined || waiting === this) FileSystem._ptr_to_update[tmp] = this;
        else if (!Array.isArray(waiting)) FileSystem._ptr_to_update[tmp] = [waiting, this];
        else if (waiting.indexOf(this) < 0) waiting.push(this);
      }
    } else {
      if (out.w && typeof this.data.value === 'number') out.w.ptr(this._server_id, this.data.value);
      else if (out.w) out.w.raw(this._server_id, String(this.data.value));
      else out.mod += `C ${this._server_id} ${this.data.value} `;
    }
  }

  /**
   * @protected
   * @param {(number | T)} model
   * @return {*}  {boolean}
   * @memberof Ptr
   */
  protected _set(model: number | T): boolean {
    if (typeof model === 'number') {
      const res = this.data.value !== model;
      this.data = {
        value: model,
      };
      return res;
    }
    if (model instanceof Model) {
      // a model the hub does not have yet has no id to compare: another model is a change (from one unsaved model
      // to another, set answered false and no bind was called)
      const res = model._server_id == null ? this.data.model !== model : this.data.value !== model._server_id;
      this.data = {
        model: model,
        value: model._server_id,
      };
      return res;
    }
    return false;
  }

  /**
   * @protected
   * @return {*}
   * @memberof Ptr
   */
  /**
   * the state of the pointer: the id its target has on the hub, 0 when it has none (it gave "[object Object]")
   */
  protected _get_state(): string {
    const target = this._target_id();
    return String(typeof target === 'number' ? target : 0);
  }

  /** the pointer takes the target of a state (an id on the hub); a state without one leaves it as it is */
  public _set_state(str: string, _map: unknown): boolean {
    const id = Number(str);
    if (!(id > 0) || this._target_id() === id) return false;
    return this.set(id);
  }

  /** the id its target has on the hub, undefined when it has none (yet) */
  private _target_id(): number | undefined {
    const data = this.data;
    const id = data.model != null && data.model._server_id != null ? data.model._server_id : data.value;
    return typeof id === 'number' ? id : undefined;
  }

  /**
   * true for the same pointer, a pointer to the same model, or the id of its target on the hub. Without it a pointer
   * was equal to every pointer (Model.equals: no attribute on either side): indexOf, contains and remove of a list
   * of pointers took the first one
   */
  public equals(m: Model | number): boolean {
    if (this === m) return true;
    if (typeof m === 'number') return this._target_id() === m;
    if (!(m instanceof Ptr)) return false;
    const mine = this.data.model;
    const theirs = m.data.model;
    if (mine != null && theirs != null) return mine === theirs;
    // one of them (or both) only knows the id of its target
    const a = this._target_id();
    const b = m._target_id();
    if (mine != null || theirs != null) return a !== undefined && a === b;
    return this.data.value === m.data.value;
  }

  /** a pointer of the same class to the same target (Model.deep_copy gave a pointer to nothing) */
  public deep_copy(): Ptr<T> {
    const named = ModelProcessManager._def[ModelProcessManager.get_object_class(this)];
    const ctor: any = named !== undefined && this instanceof named ? named : this.constructor;
    let res: Ptr<T>;
    try {
      res = new ctor();
    } catch (error) {
      res = new Ptr<T>();
    }
    if (!(res instanceof Ptr)) res = new Ptr<T>();
    if (this.data.model != null) res.data = { model: this.data.model, value: this.data.model._server_id };
    else if (this.data.value !== undefined) res.data = { value: this.data.value };
    return res;
  }
}

type _Ptr<T extends Model = any> = Ptr<T>;
declare global {
  export namespace spinal {
    export type Ptr<T extends Model = any> = _Ptr<T>;
  }
}

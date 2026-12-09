/*
 * Copyright 2026 SpinalCom - www.spinalcom.com
 *
 * This file is part of SpinalCore.
 *
 * Please read all of the following terms and conditions
 * of the Software license Agreement ("Agreement")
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

import type { Process } from '../Processes/Process';
import type { Model } from './Model';

/** attribute names in a given order, and the layouts with one more name */
interface ILayout {
  names: string[];
  next: Map<string, ILayout> | undefined;
}

const NO_NAMES = <string[]>(<unknown>Object.freeze([]));
const root: ILayout = { names: NO_NAMES, next: undefined };
// shared array of names -> its layout
const layouts = new Map<string[], ILayout>([[NO_NAMES, root]]);

/**
 * The arrays of a model the others share. Most models of a graph have the same
 * attribute names as many others (a node, its info, a relation...), the same
 * parent as their brothers, and no process : an array costs 32 bytes empty, and
 * V8 gives it 17 slots at its first push (184 bytes for one item).
 *
 * The shared arrays are frozen : the connector gives a model that changes
 * another array (Model.add_attr, rem_attr, bind, Lst.push...), it never changes
 * a shared one. A program reading _attribute_names or _parents gets the array of
 * the moment, the next change replaces it.
 * @export
 * @class ModelArrays
 */
export class ModelArrays {
  /** names beyond which a model (a map, a set) gets an array of its own */
  public static max_shared_names: number = 32;
  /** layouts of names known at most, the next ones are not shared */
  public static max_layouts: number = 16384;

  public static readonly NO_NAMES: string[] = NO_NAMES;
  public static readonly NO_PARENTS = <Model[]>(<unknown>Object.freeze([]));
  public static readonly NO_PROCESSES = <Process[]>(<unknown>Object.freeze([]));

  /**
   * the attribute names of a model with one more name
   * @static
   * @param {string[]} names
   * @param {string} name
   * @return {*}  {string[]}
   * @memberof ModelArrays
   */
  public static withName(names: string[], name: string): string[] {
    const layout = layouts.get(names);
    if (layout === undefined) {
      // an array of its own
      names.push(name);
      return names;
    }
    let next = layout.next === undefined ? undefined : layout.next.get(name);
    if (next === undefined) {
      const longer = names.concat([name]);
      if (
        longer.length > ModelArrays.max_shared_names ||
        layouts.size >= ModelArrays.max_layouts
      ) {
        return longer;
      }
      next = { names: <string[]>Object.freeze(longer), next: undefined };
      if (layout.next === undefined) layout.next = new Map();
      layout.next.set(name, next);
      layouts.set(next.names, next);
    }
    return next.names;
  }

  /**
   * the attribute names of a model without the one at index
   * @static
   * @param {string[]} names
   * @param {number} index
   * @return {*}  {string[]}
   * @memberof ModelArrays
   */
  public static withoutName(names: string[], index: number): string[] {
    if (!layouts.has(names)) {
      names.splice(index, 1);
      return names;
    }
    let fewer = NO_NAMES;
    for (let i = 0; i < names.length; i++) {
      if (i !== index) fewer = ModelArrays.withName(fewer, names[i]);
    }
    return fewer;
  }

  /** true when parent is a parent of model */
  public static hasParent(model: Model, parent: Model): boolean {
    const par = model._par;
    return par === parent || (Array.isArray(par) && par.indexOf(parent) >= 0);
  }

  /** model gets one more parent : held as is, an array from the second one */
  public static addParent(model: Model, parent: Model): void {
    const par = model._par;
    if (par === undefined) model._par = parent;
    else if (Array.isArray(par)) par.push(parent);
    else model._par = [par, parent];
  }

  /** removes parent from the parents of model, true when it was one */
  public static removeParent(model: Model, parent: Model): boolean {
    const par = model._par;
    if (par === parent) {
      model._par = undefined;
      return true;
    }
    if (!Array.isArray(par)) return false;
    const i = par.indexOf(parent);
    if (i < 0) return false;
    par.splice(i, 1);
    if (par.length === 1) model._par = par[0];
    return true;
  }

  /**
   * the parents of a model with one more parent. A model added next to brother
   * (the previous attribute or item of parent) shares its array when it holds
   * only parent
   * @static
   * @param {Model[]} parents
   * @param {Model} parent
   * @param {Model} [brother]
   * @return {*}  {Model[]}
   * @memberof ModelArrays
   */
  public static withParent(
    parents: Model[],
    parent: Model,
    brother?: Model
  ): Model[] {
    if (parents.length === 0) {
      const shared = brother != null ? brother._parents : undefined;
      if (
        shared !== undefined &&
        shared.length === 1 &&
        shared[0] === parent &&
        Object.isFrozen(shared)
      ) {
        return shared;
      }
      return <Model[]>Object.freeze([parent]);
    }
    if (Object.isFrozen(parents)) return parents.concat([parent]);
    parents.push(parent);
    return parents;
  }

  /**
   * the parents of a model without the one at index
   * @static
   * @param {Model[]} parents
   * @param {number} index
   * @return {*}  {Model[]}
   * @memberof ModelArrays
   */
  public static withoutParent(parents: Model[], index: number): Model[] {
    if (!Object.isFrozen(parents)) {
      parents.splice(index, 1);
      return parents;
    }
    if (parents.length === 1) return ModelArrays.NO_PARENTS;
    const fewer = parents.slice();
    fewer.splice(index, 1);
    return fewer;
  }

  /**
   * the processes of a model with one more process
   * @static
   * @param {Process[]} processes
   * @param {Process} process
   * @return {*}  {Process[]}
   * @memberof ModelArrays
   */
  public static withProcess(
    processes: Process[],
    process: Process
  ): Process[] {
    if (processes === ModelArrays.NO_PROCESSES) return [process];
    processes.push(process);
    return processes;
  }

  /**
   * a model of an answer of the hub keeps only what its own arrays hold
   * (attribute names past max_shared_names, several parents)
   * @static
   * @param {Model} model
   * @memberof ModelArrays
   */
  public static compact(model: Model): void {
    const names = model._attribute_names;
    if (names.length > 0 && !layouts.has(names)) {
      model._attribute_names = names.slice();
    }
  }
}

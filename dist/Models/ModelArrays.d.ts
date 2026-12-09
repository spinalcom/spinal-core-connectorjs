import type { Process } from '../Processes/Process';
import type { Model } from './Model';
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
export declare class ModelArrays {
    /** names beyond which a model (a map, a set) gets an array of its own */
    static max_shared_names: number;
    /** layouts of names known at most, the next ones are not shared */
    static max_layouts: number;
    static readonly NO_NAMES: string[];
    static readonly NO_PARENTS: Model[];
    static readonly NO_PROCESSES: Process[];
    /**
     * the attribute names of a model with one more name
     * @static
     * @param {string[]} names
     * @param {string} name
     * @return {*}  {string[]}
     * @memberof ModelArrays
     */
    static withName(names: string[], name: string): string[];
    /**
     * the attribute names of a model without the one at index
     * @static
     * @param {string[]} names
     * @param {number} index
     * @return {*}  {string[]}
     * @memberof ModelArrays
     */
    static withoutName(names: string[], index: number): string[];
    /** true when parent is a parent of model */
    static hasParent(model: Model, parent: Model): boolean;
    /** model gets one more parent : held as is, an array from the second one */
    static addParent(model: Model, parent: Model): void;
    /** removes parent from the parents of model, true when it was one */
    static removeParent(model: Model, parent: Model): boolean;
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
    static withParent(parents: Model[], parent: Model, brother?: Model): Model[];
    /**
     * the parents of a model without the one at index
     * @static
     * @param {Model[]} parents
     * @param {number} index
     * @return {*}  {Model[]}
     * @memberof ModelArrays
     */
    static withoutParent(parents: Model[], index: number): Model[];
    /**
     * the processes of a model with one more process
     * @static
     * @param {Process[]} processes
     * @param {Process} process
     * @return {*}  {Process[]}
     * @memberof ModelArrays
     */
    static withProcess(processes: Process[], process: Process): Process[];
    /**
     * a model of an answer of the hub keeps only what its own arrays hold
     * (attribute names past max_shared_names, several parents)
     * @static
     * @param {Model} model
     * @memberof ModelArrays
     */
    static compact(model: Model): void;
}

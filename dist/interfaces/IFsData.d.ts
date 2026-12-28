import type { Model } from '../Models/Model';
/**
 * the commands of a batch: the creations (N) go before the changes (C) referring to them
 * @export
 * @interface IFsData
 */
import type { CommandWriter } from '../FileSystem/HubCommands';
import type { Wrote } from '../FileSystem/HubLedger';
export interface IFsData {
    cre: string;
    mod: string;
    /**
     * the writer of binary or JSON commands, when every hub taking the batch reads them (SpinalHub 4.4.0) : the models
     * write in it instead of cre and mod
     */
    w?: CommandWriter;
    /**
     * length the batch may reach: a container with a new model that doesn't fit anymore is written in a
     * next batch (later), its new models that fit are created in this one (see FileSystem._register)
     */
    budget?: number;
    /** the containers to write again in a next batch */
    later?: Model[];
    /** the models taken from FileSystem._objects_to_send for this batch */
    taken?: Model[];
    /** its number among the requests with changes of the program (HubConnection.batches), once it leaves */
    batch?: number;
    /** what it adds to values (add()), the pushes and removes of lists */
    ops?: Wrote[];
    /** it carries what connections that closed left, and nothing else: tried that many times (HubConnection.leftTurn) */
    left?: number;
    /** the models given a temporary id in this batch */
    registered?: Model[];
    /** new models whose data is written after, from the top: a deep graph overflowed the stack (see
     * FileSystem.set_server_id_if_necessary) */
    deferred?: Model[];
    /** new models nested in one another being written */
    depth?: number;
    /**
     * the commands K written in this batch (the nodes of a graph, spinal-core-connectorjs/graph), in order: given back
     * to FileSystem._graph with the answer of the request, or when the batch is dropped
     */
    nodeOps?: unknown[];
    /**
     * set when every hub taking the batch knows the nodes of a graph as models and gives this session their operations
     * (FileSystem._hub_graph_nodes): the commands K can be written; epoch: what the versions of the nodes are tied to
     */
    graph?: {
        epoch: unknown;
    };
    /**
     * what is written in the models the hub has, kept for the hub that may take over (the hubs of a pair, HubLedger):
     * the values added, the changes of the lists, the lists and the attributes written whole. Undefined: not kept
     */
    wrote?: Wrote[];
    /** the connection that keeps it (one, when several take the batch) */
    keeper?: unknown;
}

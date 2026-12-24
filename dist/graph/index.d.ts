/**
 * The nodes of a graph as models of the hub (SpinalHub 4.7.0 alpha): require('spinal-core-connectorjs/graph').
 * Loading it registers the class GraphNode and has the connector ask the hub for the links of the nodes; a program
 * that does not load it carries none of it.
 */
export { HubNode, GraphNode, GraphError, graph, type NodeRef, type ModelRef, type GraphAnswer, type GraphRelation, type GraphChange, type ChildrenOptions, type ChildrenPage, type ChildrenEvent, type ParentsEvent, } from './GraphNode';

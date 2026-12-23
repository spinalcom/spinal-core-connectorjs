"use strict";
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
Object.defineProperty(exports, "__esModule", { value: true });
exports.graph = exports.GraphError = exports.GraphNode = exports.HubNode = void 0;
/**
 * The nodes of a graph as models of the hub (SpinalHub 4.7.0 alpha): require('spinal-core-connectorjs/graph').
 * Loading it registers the class GraphNode and has the connector ask the hub for the links of the nodes; a program
 * that does not load it carries none of it.
 */
var GraphNode_1 = require("./GraphNode");
Object.defineProperty(exports, "HubNode", { enumerable: true, get: function () { return GraphNode_1.HubNode; } });
Object.defineProperty(exports, "GraphNode", { enumerable: true, get: function () { return GraphNode_1.GraphNode; } });
Object.defineProperty(exports, "GraphError", { enumerable: true, get: function () { return GraphNode_1.GraphError; } });
Object.defineProperty(exports, "graph", { enumerable: true, get: function () { return GraphNode_1.graph; } });
//# sourceMappingURL=index.js.map
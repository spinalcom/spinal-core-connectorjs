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
exports.loadParentRelation = exports.guid = exports.consumeBatch = exports.childrenPage = exports.nodesByStaticId = exports.NativeRelation = exports.ensureContextsLoaded = exports.CHILDREN_PAGE = exports.SpinalGraphDataError = exports.setGraphLayout = exports.setEventEmitter = exports.hubIsNative = exports.graphSettled = exports.graphReady = exports.graphLayout = exports._testHooks = exports.HUB_SEARCH_MAX_LIMIT = exports.HUB_DATA_PAGE = exports.foldName = exports.SpinalSet = exports.SpinalNodePointer = exports.SpinalMap = exports.SpinalRelationRef = exports.SpinalRelationLstPtrLst = exports.SpinalRelationPtrLst = exports.SpinalRelationLstPtr = exports.SPINAL_RELATION_TYPE = exports.SPINAL_RELATION_LST_PTR_LST_TYPE = exports.SPINAL_RELATION_PTR_LST_TYPE = exports.SPINAL_RELATION_LST_PTR_TYPE = exports.SpinalRelationFactory = exports.SpinalNode = exports.DEFAULT_FIND_PREDICATE = exports.SpinalGraph = exports.SpinalContext = exports.REMOVE_CHILD_EVENT = exports.REMOVE_CHILDREN_EVENT = exports.ADD_CHILD_IN_CONTEXT_EVENT = exports.ADD_CHILD_EVENT = void 0;
var constants_1 = require("./constants");
Object.defineProperty(exports, "ADD_CHILD_EVENT", { enumerable: true, get: function () { return constants_1.ADD_CHILD_EVENT; } });
Object.defineProperty(exports, "ADD_CHILD_IN_CONTEXT_EVENT", { enumerable: true, get: function () { return constants_1.ADD_CHILD_IN_CONTEXT_EVENT; } });
Object.defineProperty(exports, "REMOVE_CHILDREN_EVENT", { enumerable: true, get: function () { return constants_1.REMOVE_CHILDREN_EVENT; } });
Object.defineProperty(exports, "REMOVE_CHILD_EVENT", { enumerable: true, get: function () { return constants_1.REMOVE_CHILD_EVENT; } });
var SpinalContext_1 = require("./Nodes/SpinalContext");
Object.defineProperty(exports, "SpinalContext", { enumerable: true, get: function () { return SpinalContext_1.SpinalContext; } });
var SpinalGraph_1 = require("./Nodes/SpinalGraph");
Object.defineProperty(exports, "SpinalGraph", { enumerable: true, get: function () { return SpinalGraph_1.SpinalGraph; } });
var SpinalNode_1 = require("./Nodes/SpinalNode");
Object.defineProperty(exports, "DEFAULT_FIND_PREDICATE", { enumerable: true, get: function () { return SpinalNode_1.DEFAULT_FIND_PREDICATE; } });
Object.defineProperty(exports, "SpinalNode", { enumerable: true, get: function () { return SpinalNode_1.SpinalNode; } });
var SpinalRelationFactory_1 = require("./Relations/SpinalRelationFactory");
Object.defineProperty(exports, "SpinalRelationFactory", { enumerable: true, get: function () { return SpinalRelationFactory_1.SpinalRelationFactory; } });
Object.defineProperty(exports, "SPINAL_RELATION_LST_PTR_TYPE", { enumerable: true, get: function () { return SpinalRelationFactory_1.SPINAL_RELATION_LST_PTR_TYPE; } });
Object.defineProperty(exports, "SPINAL_RELATION_PTR_LST_TYPE", { enumerable: true, get: function () { return SpinalRelationFactory_1.SPINAL_RELATION_PTR_LST_TYPE; } });
Object.defineProperty(exports, "SPINAL_RELATION_LST_PTR_LST_TYPE", { enumerable: true, get: function () { return SpinalRelationFactory_1.SPINAL_RELATION_LST_PTR_LST_TYPE; } });
Object.defineProperty(exports, "SPINAL_RELATION_TYPE", { enumerable: true, get: function () { return SpinalRelationFactory_1.SPINAL_RELATION_TYPE; } });
var SpinalRelationLstPtr_1 = require("./Relations/SpinalRelationLstPtr");
Object.defineProperty(exports, "SpinalRelationLstPtr", { enumerable: true, get: function () { return SpinalRelationLstPtr_1.SpinalRelationLstPtr; } });
var SpinalRelationPtrLst_1 = require("./Relations/SpinalRelationPtrLst");
Object.defineProperty(exports, "SpinalRelationPtrLst", { enumerable: true, get: function () { return SpinalRelationPtrLst_1.SpinalRelationPtrLst; } });
var SpinalRelationLstPtrLst_1 = require("./Relations/SpinalRelationLstPtrLst");
Object.defineProperty(exports, "SpinalRelationLstPtrLst", { enumerable: true, get: function () { return SpinalRelationLstPtrLst_1.SpinalRelationLstPtrLst; } });
var SpinalRelationRef_1 = require("./Relations/SpinalRelationRef");
Object.defineProperty(exports, "SpinalRelationRef", { enumerable: true, get: function () { return SpinalRelationRef_1.SpinalRelationRef; } });
var SpinalMap_1 = require("./SpinalMap");
Object.defineProperty(exports, "SpinalMap", { enumerable: true, get: function () { return SpinalMap_1.SpinalMap; } });
var SpinalNodePointer_1 = require("./SpinalNodePointer");
Object.defineProperty(exports, "SpinalNodePointer", { enumerable: true, get: function () { return SpinalNodePointer_1.SpinalNodePointer; } });
var SpinalSet_1 = require("./SpinalSet");
Object.defineProperty(exports, "SpinalSet", { enumerable: true, get: function () { return SpinalSet_1.SpinalSet; } });
var HubSearch_1 = require("./HubSearch");
Object.defineProperty(exports, "foldName", { enumerable: true, get: function () { return HubSearch_1.foldName; } });
Object.defineProperty(exports, "HUB_DATA_PAGE", { enumerable: true, get: function () { return HubSearch_1.HUB_DATA_PAGE; } });
Object.defineProperty(exports, "HUB_SEARCH_MAX_LIMIT", { enumerable: true, get: function () { return HubSearch_1.HUB_SEARCH_MAX_LIMIT; } });
// Both layouts of a node (SpinalHub 4.7.0 alpha: a converted hub keeps a node as one model of the hub)
var layout_1 = require("./layout");
Object.defineProperty(exports, "_testHooks", { enumerable: true, get: function () { return layout_1._testHooks; } });
Object.defineProperty(exports, "graphLayout", { enumerable: true, get: function () { return layout_1.graphLayout; } });
Object.defineProperty(exports, "graphReady", { enumerable: true, get: function () { return layout_1.graphReady; } });
Object.defineProperty(exports, "graphSettled", { enumerable: true, get: function () { return layout_1.graphSettled; } });
Object.defineProperty(exports, "hubIsNative", { enumerable: true, get: function () { return layout_1.hubIsNative; } });
Object.defineProperty(exports, "setEventEmitter", { enumerable: true, get: function () { return layout_1.setEventEmitter; } });
Object.defineProperty(exports, "setGraphLayout", { enumerable: true, get: function () { return layout_1.setGraphLayout; } });
Object.defineProperty(exports, "SpinalGraphDataError", { enumerable: true, get: function () { return layout_1.SpinalGraphDataError; } });
var NativeNode_1 = require("./Nodes/NativeNode");
Object.defineProperty(exports, "CHILDREN_PAGE", { enumerable: true, get: function () { return NativeNode_1.CHILDREN_PAGE; } });
Object.defineProperty(exports, "ensureContextsLoaded", { enumerable: true, get: function () { return NativeNode_1.ensureContextsLoaded; } });
Object.defineProperty(exports, "NativeRelation", { enumerable: true, get: function () { return NativeNode_1.NativeRelation; } });
var hubNodes_1 = require("./hubNodes");
Object.defineProperty(exports, "nodesByStaticId", { enumerable: true, get: function () { return hubNodes_1.nodesByStaticId; } });
Object.defineProperty(exports, "childrenPage", { enumerable: true, get: function () { return hubNodes_1.childrenPage; } });
var Utilities_1 = require("./Utilities");
Object.defineProperty(exports, "consumeBatch", { enumerable: true, get: function () { return Utilities_1.consumeBatch; } });
Object.defineProperty(exports, "guid", { enumerable: true, get: function () { return Utilities_1.guid; } });
Object.defineProperty(exports, "loadParentRelation", { enumerable: true, get: function () { return Utilities_1.loadParentRelation; } });
//# sourceMappingURL=index.js.map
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
exports.SpinalRelationFactory = exports.RELATION_TYPE_LIST = exports.SPINAL_RELATION_LST_PTR_LST_TYPE = exports.SPINAL_RELATION_PTR_LST_TYPE = exports.SPINAL_RELATION_LST_PTR_TYPE = exports.SPINAL_RELATION_TYPE = void 0;
const constants_1 = require("../constants");
Object.defineProperty(exports, "RELATION_TYPE_LIST", { enumerable: true, get: function () { return constants_1.RELATION_TYPE_LIST; } });
Object.defineProperty(exports, "SPINAL_RELATION_LST_PTR_TYPE", { enumerable: true, get: function () { return constants_1.SPINAL_RELATION_LST_PTR_TYPE; } });
Object.defineProperty(exports, "SPINAL_RELATION_PTR_LST_TYPE", { enumerable: true, get: function () { return constants_1.SPINAL_RELATION_PTR_LST_TYPE; } });
Object.defineProperty(exports, "SPINAL_RELATION_LST_PTR_LST_TYPE", { enumerable: true, get: function () { return constants_1.SPINAL_RELATION_LST_PTR_LST_TYPE; } });
Object.defineProperty(exports, "SPINAL_RELATION_TYPE", { enumerable: true, get: function () { return constants_1.SPINAL_RELATION_TYPE; } });
const SpinalRelationLstPtr_1 = require("./SpinalRelationLstPtr");
const SpinalRelationPtrLst_1 = require("./SpinalRelationPtrLst");
const SpinalRelationRef_1 = require("./SpinalRelationRef");
const SpinalRelationLstPtrLst_1 = require("./SpinalRelationLstPtrLst");
const NativeNode_1 = require("../Nodes/NativeNode");
/**
 * Namespace for general relation functions.
 * @abstract
 */
class SpinalRelationFactory {
    /**
     * Create a new relation of relationType with the relationName.
     * @param {SpinalNode} parent Parent of the relation
     * @param {string} relationName Name of the relation
     * @param {string} relationType Type of the relation
     * @returns {SpinalRelationRef | SpinalRelationLstPtr | SpinalRelationPtrLst | SpinalRelationLstPtrLst} A new SpinalRelation
     */
    static getNewRelation(parent, relationName, relationType) {
        switch (relationType) {
            case constants_1.SPINAL_RELATION_TYPE:
                return new SpinalRelationRef_1.SpinalRelationRef(parent, relationName);
            case constants_1.SPINAL_RELATION_LST_PTR_TYPE:
                return new SpinalRelationLstPtr_1.SpinalRelationLstPtr(parent, relationName);
            case constants_1.SPINAL_RELATION_LST_PTR_LST_TYPE:
                return new SpinalRelationLstPtrLst_1.SpinalRelationLstPtrLst(parent, relationName);
            case constants_1.SPINAL_RELATION_PTR_LST_TYPE:
                return new SpinalRelationPtrLst_1.SpinalRelationPtrLst(parent, relationName);
            default:
                throw new Error('Unknown relationType');
        }
    }
    /**
     * @param {AnySpinalRelation} relation
     * @return {*}  {(relation is (SpinalRelationLstPtr | SpinalRelationPtrLst) & boolean)}
     */
    static canUpgradeRelation(relation) {
        // (the relation of a node of the hub has one way to be stored)
        if ((0, NativeNode_1.isNativeRelation)(relation))
            return false;
        const canUpgrade = constants_1.SPINAL_RELATION_THAT_CAN_UPGRADE.includes(relation.getType());
        const hasEnoughChildren = relation.getNbChildren() >= constants_1.LST_PTR_LST_UPGRADE_SIZE;
        return canUpgrade && hasEnoughChildren;
    }
    /**
     * @param {(SpinalRelationLstPtr | SpinalRelationPtrLst)} relation
     * @param {SpinalNode} nodeParent
     * @return {*}  {Promise<SpinalRelationLstPtrLst>}
     */
    static async upgradeRelationToLstPtrLst(relation, nodeParent) {
        if (!(relation instanceof SpinalRelationLstPtr_1.SpinalRelationLstPtr) &&
            !(relation instanceof SpinalRelationPtrLst_1.SpinalRelationPtrLst)) {
            throw new Error('Cannot upgrade this type of relation');
        }
        if ((0, NativeNode_1.isNativeRelation)(relation))
            return relation;
        if (typeof relation.isInUpgradeProcess !== 'undefined') {
            return relation.isInUpgradeProcess;
        }
        relation.isInUpgradeProcess =
            SpinalRelationFactory._upgradeRelationToLstPtrLst(relation, nodeParent);
        return relation.isInUpgradeProcess;
    }
    static async _upgradeRelationToLstPtrLst(relation, nodeParent) {
        const newRelation = nodeParent._createRelation(relation.name.get(), constants_1.SPINAL_RELATION_LST_PTR_LST_TYPE);
        for (const contextId of relation.getContextIds()) {
            newRelation.addContextId(contextId);
        }
        const promiseArray = [];
        // use getChildren an not getChidlrenGen because an interator may cause errors
        for await (const child of relation.getChildrenGen(0, false)) {
            promiseArray.push(newRelation.addChild(child));
        }
        promiseArray.push(relation.removeFromGraph());
        await Promise.all(promiseArray);
        return newRelation;
    }
}
exports.SpinalRelationFactory = SpinalRelationFactory;
//# sourceMappingURL=SpinalRelationFactory.js.map
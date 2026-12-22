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
exports.connectorVersion = connectorVersion;
/**
 * the version in the package.json of the connector ('unknown' when it can't be read): what the hub is told
 * (FileSystem.CONNECTOR) and what spinalCore.version gives (it said 2.5.22 whatever the version)
 */
function connectorVersion() {
    try {
        return require('../../package.json').version;
    }
    catch (error) {
        return 'unknown';
    }
}
//# sourceMappingURL=connectorVersion.js.map
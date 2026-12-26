"use strict";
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
Object.defineProperty(exports, "__esModule", { value: true });
exports.HUB_REFUSED = exports.HubRefusedError = void 0;
exports.loadError = loadError;
/**
 * The hub answered, and refused: the account of the connection has no right to what was asked (the rights of the
 * hub, SpinalHub 4.8.0). Not the same as a path that is not there: nothing is created in its place, asking again gives
 * the same. A callback gets the text 'refused' in place of true (HUB_REFUSED).
 */
class HubRefusedError extends Error {
    constructor(message) {
        super(message);
        this.code = 'refused';
        this.name = 'HubRefusedError';
    }
}
exports.HubRefusedError = HubRefusedError;
/** what the callback of a load gets as error when the hub refused it */
exports.HUB_REFUSED = 'refused';
/** the error of a load that failed, for the program that awaits it */
function loadError(what, asked, error) {
    if (error !== exports.HUB_REFUSED)
        return new Error(what);
    return new HubRefusedError(`${what}: the hub refused ${asked} to the account of this connection (its rights)`);
}
//# sourceMappingURL=HubRefusedError.js.map
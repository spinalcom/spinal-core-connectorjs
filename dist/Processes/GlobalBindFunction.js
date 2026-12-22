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
exports.bind = bind;
const Model_1 = require("../Models/Model");
function bind(model, func, onchange_construction = true) {
    if (model instanceof Model_1.Model) {
        return model.bind(func, onchange_construction);
    }
    // every model of the list, with one process (a return in the loop bound the first model only): func is called
    // once per round whatever the number of models changed, and once at construction
    let process;
    for (const m of model) {
        if (process === undefined) {
            const bound = m.bind(func, onchange_construction);
            process = typeof func === 'function' ? bound : func;
        }
        else
            m.bind(process, false);
    }
    return process;
}
globalThis.bind = bind;
//# sourceMappingURL=GlobalBindFunction.js.map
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
exports.parseHubUrl = parseHubUrl;
/**
 * new URL() of a hub URL that never puts the URL in its error: Node writes the text of an invalid URL in the error
 * (in its message up to Node 16, in its input property after), and a hub URL holds the password of the hub user, so a
 * crash printed it in the logs.
 * @export
 * @param {string} url
 * @return {*}  {URL}
 */
function parseHubUrl(url) {
    try {
        return new URL(url);
    }
    catch (_error) {
        throw new TypeError('Invalid hub URL (the URL is not shown: it holds the password)');
    }
}
//# sourceMappingURL=parseHubUrl.js.map
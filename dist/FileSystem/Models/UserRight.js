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
var __extends = (this && this.__extends) || (function () {
    var extendStatics = function (d, b) {
        extendStatics = Object.setPrototypeOf ||
            ({ __proto__: [] } instanceof Array && function (d, b) { d.__proto__ = b; }) ||
            function (d, b) { for (var p in b) if (Object.prototype.hasOwnProperty.call(b, p)) d[p] = b[p]; };
        return extendStatics(d, b);
    };
    return function (d, b) {
        if (typeof b !== "function" && b !== null)
            throw new TypeError("Class extends value " + String(b) + " is not a constructor or null");
        extendStatics(d, b);
        function __() { this.constructor = d; }
        d.prototype = b === null ? Object.create(b) : (__.prototype = b.prototype, new __());
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.UserRight = void 0;
var Model_1 = require("../../Models/Model");
/**
 * @export
 * @class UserRight
 * @extends {Model}
 */
var UserRight = /** @class */ (function (_super) {
    __extends(UserRight, _super);
    /**
     * Creates an instance of UserRight.
     * @memberof UserRight
     */
    function UserRight() {
        return _super.call(this) || this;
    }
    /**
     * @return {*}  {boolean}
     * @memberof UserRight
     */
    UserRight.prototype.set = function () {
        console.error('Set a UserRight is not allowed.');
        return false;
    };
    /**
     * @static
     * @type {string}
     * @memberof UserRight
     */
    UserRight._constructorName = 'UserRight';
    return UserRight;
}(Model_1.Model));
exports.UserRight = UserRight;
//# sourceMappingURL=UserRight.js.map
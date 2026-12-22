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

import { Model } from '../Models/Model';
import type { Process } from './Process';

export function bind(
  model: Model | Model[],
  func: Process | (() => void),
  onchange_construction: boolean = true
): Process {
  if (model instanceof Model) {
    return model.bind(func, onchange_construction);
  }
  // every model of the list, with one process (a return in the loop bound the first model only): func is called
  // once per round whatever the number of models changed, and once at construction
  let process: Process | undefined;
  for (const m of model) {
    if (process === undefined) {
      const bound = m.bind(func, onchange_construction);
      process = typeof func === 'function' ? bound : func;
    } else m.bind(process, false);
  }
  return process;
}

declare global {
  function bind(
    model: Model | Model[],
    func: Process | (() => void),
    onchange_construction: boolean
  ): Process;
}

globalThis.bind = bind;

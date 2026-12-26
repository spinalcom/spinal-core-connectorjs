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
import type { IHubTlsOptions } from '../Utils/hubTls';

/**
 * what spinalCore.connect / connectWithSessionId take besides the url
 * @export
 * @interface IConnectOptions
 */
export interface IConnectOptions {
  /** Node : the client certificate, its key and the authorities of the hub, as PEM files (else FileSystem.tls) */
  tls?: IHubTlsOptions;
}

/**
 * @export
 * @interface IOptionFileSystem
 */
export interface IOptionFileSystem {
  protocol: string;
  url: string;
  port?: string | number;
  userid?: string | number;
  password?: string;
  sessionId?: number;
  home_dir: string;
  accessToken?: string;
  tls?: IHubTlsOptions;
  /** the other hubs of the pair (Node): see spinalCore.connect */
  hubs?: string[];
}
/**
 * @export
 * @interface IOptionFileSystemWithUser
 */
export interface IOptionFileSystemWithUser {
  protocol: string;
  url: string;
  port?: string | number;
  userid: string | number;
  password: string;
  home_dir: string;
  accessToken?: string;
  tls?: IHubTlsOptions;
  /** the other hubs of the pair (Node): see spinalCore.connect */
  hubs?: string[];
}

/**
 * @export
 * @interface IOptionFileSystemWithSessionId
 */
export interface IOptionFileSystemWithSessionId {
  protocol: string;
  url: string;
  port?: string | number;
  sessionId: number;
  home_dir: string;
  accessToken?: string;
  tls?: IHubTlsOptions;
  /** the other hubs of the pair (Node): see spinalCore.connect */
  hubs?: string[];
}

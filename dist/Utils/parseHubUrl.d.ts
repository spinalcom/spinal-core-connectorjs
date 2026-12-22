/**
 * new URL() of a hub URL that never puts the URL in its error: Node writes the text of an invalid URL in the error
 * (in its message up to Node 16, in its input property after), and a hub URL holds the password of the hub user, so a
 * crash printed it in the logs.
 * @export
 * @param {string} url
 * @return {*}  {URL}
 */
export declare function parseHubUrl(url: string): URL;

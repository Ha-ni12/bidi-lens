/* Node entry point for the shared browser core.
 *
 * The rules live in extension/core as classic scripts so the extension can
 * inject them without a bundler. Importing them here runs their IIFEs against
 * globalThis, which is all the CLI needs.
 */
import "../../extension/core/chars.js";
import "../../extension/core/i18n.js";
import "../../extension/core/tokens.js";
import "../../extension/core/controls.js";
import "../../extension/core/rules.js";

export const BidiLens = globalThis.BidiLens;

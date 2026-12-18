import { isProd } from "../env";
import { emailConfigured } from "../email";

/**
 * On your own computer without email settings, the link is returned to the page so you can click it.
 * Never in production, and never once real emails are being sent.
 */
export const devLink = (url: string): string | undefined => (!isProd() && !emailConfigured() ? url : undefined);

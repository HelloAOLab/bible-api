import { z } from 'zod';

// What people can enter. The dashboard checks its forms with this file too, so it can only use what browsers have.

const text = z.string().trim().min(1, 'This is required');

export const slug = z
    .string()
    .regex(
        /^[a-z0-9][a-z0-9-]{1,63}$/,
        'Use 2 to 64 lowercase letters, digits and dashes'
    );
export const groupName = text.max(200);
export const groupDescription = z.string().max(2000);
export const inviteEmail = z.email('Use an email address').max(320);
export const tokenName = text.max(100);
export const revisionMessage = z.string().trim().max(2000);
/** Who has recorded what is proposed, and that it can be shared. */
export const proposalMessage = text.max(2000);
/** Why something was refused or removed. */
export const reason = text.max(2000);
export const importUrl = z.url('Use a full web address').max(2000);

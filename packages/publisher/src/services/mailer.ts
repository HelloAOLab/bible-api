export interface Email {
    to: string;
    subject: string;
    text: string;
}

export interface Mailer {
    /** Sends an email. Returns whether it was sent. Never throws. */
    send(email: Email): Promise<boolean>;
}

/** Sends emails with Resend (https://resend.com). Without an API key, nothing is sent. */
export function createMailer(apiKey: string, from: string): Mailer {
    return {
        async send(email) {
            if (!apiKey) {
                console.warn('RESEND_API_KEY is not set, so no email was sent');
                return false;
            }
            try {
                const response = await fetch('https://api.resend.com/emails', {
                    method: 'POST',
                    headers: {
                        Authorization: `Bearer ${apiKey}`,
                        'Content-Type': 'application/json',
                    },
                    body: JSON.stringify({ from, ...email }),
                    signal: AbortSignal.timeout(10_000),
                });
                if (!response.ok) {
                    console.error(
                        'Resend refused an email',
                        response.status,
                        await response.text()
                    );
                }
                return response.ok;
            } catch (error) {
                console.error('Could not send an email', error);
                return false;
            }
        },
    };
}

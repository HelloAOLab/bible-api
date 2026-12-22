import { AwsClient } from 'aws4fetch';

export interface Email {
    to: string;
    subject: string;
    text: string;
}

export interface Mailer {
    /** Sends an email. Returns whether it was sent. Never throws. */
    send(email: Email): Promise<boolean>;
}

export interface MailerSettings {
    from: string;
    // Settings that weren't filled in are missing, or empty.
    region: string | undefined;
    accessKeyId: string | undefined;
    secretAccessKey: string | undefined;
}

/** Sends emails with Amazon SES. Without all of its settings, nothing is sent. */
export function createMailer(settings: MailerSettings): Mailer {
    const { from, region, accessKeyId, secretAccessKey } = settings;
    if (!region || !accessKeyId || !secretAccessKey) {
        return {
            send() {
                console.warn('SES is not set up, so no email was sent');
                return Promise.resolve(false);
            },
        };
    }
    const aws = new AwsClient({
        accessKeyId,
        secretAccessKey,
        region,
        service: 'ses',
        // Otherwise the person could get the same email more than once.
        retries: 0,
    });
    return {
        async send({ to, subject, text }) {
            try {
                const response = await aws.fetch(
                    `https://email.${region}.amazonaws.com/v2/email/outbound-emails`,
                    {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                            FromEmailAddress: from,
                            Destination: { ToAddresses: [to] },
                            Content: {
                                Simple: {
                                    Subject: {
                                        Data: subject,
                                        Charset: 'UTF-8',
                                    },
                                    Body: {
                                        Text: { Data: text, Charset: 'UTF-8' },
                                    },
                                },
                            },
                        }),
                        signal: AbortSignal.timeout(10_000),
                    }
                );
                if (!response.ok) {
                    console.error(
                        'SES refused an email',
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

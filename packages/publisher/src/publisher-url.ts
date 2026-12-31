/**
 * Which of its addresses the publisher was reached at. MCP clients only work with the address that they were given, and
 * people may give them either one. Any other address, such as the one of a preview, counts as the main one.
 */
export function publisherUrlFor(
    {
        PUBLISHER_URL,
        DASHBOARD_URL,
    }: Pick<Env, 'PUBLISHER_URL' | 'DASHBOARD_URL'>,
    requestUrl: string
): string {
    const { origin } = new URL(requestUrl);
    return (
        [PUBLISHER_URL, DASHBOARD_URL].find((url) => url === origin) ??
        PUBLISHER_URL
    );
}

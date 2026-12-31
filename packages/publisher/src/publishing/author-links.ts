import type {
    DatasetAuthorTextSummary,
    DatasetAuthorTextTranslation,
} from '@helloao/tools/generation/dataset.js';
import {
    checkAuthorTextTranslation,
    compareAuthorTextTranslations,
    compareTexts,
    type AuthorTextTranslationCheck,
} from '@helloao/tools/generation/texts.js';
import { hashJson } from '@helloao/tools/publishing/versions.js';
import { and, eq } from 'drizzle-orm';
import type { AuthorIndex, AuthorIndexText } from '../author-index.js';
import type { Database, Transaction } from '../db/client.js';
import { publications, resources, revisions } from '../db/schema.js';
import type { GroupId } from '../ids.js';
import { TARGET_NAMES, type PublishTarget } from '../targets.js';

// The files of an author also say things that come from other authors: the names of the people who are credited, the texts
// that others credit the author in, and the translations of the author's texts. Each author is published on their own, so
// what matters is what is in the same API at that moment. When it changes, refresh.ts publishes the author again.

export interface AuthorLinks {
    /** The names of everyone who is credited, and of the author. */
    names: Record<string, string>;
    /** The author's texts whose original is in the API too, and fits. */
    translated: string[];
    /** The translations of each of the author's texts. */
    translations: Record<string, DatasetAuthorTextTranslation[]>;
    contributions: DatasetAuthorTextSummary[];
}

export type AuthorIndexes = ReadonlyMap<string, AuthorIndex>;

/** What is in an API of an author, and who may know about it. */
export interface PublishedAuthor extends AuthorIndex {
    groupId: GroupId;
    isFree: boolean;
}
export type PublishedAuthors = ReadonlyMap<string, PublishedAuthor>;

/** Leaves out what only the members of other groups may know. */
export const visibleTo = (groupId: GroupId, authors: PublishedAuthors) =>
    new Map([...authors].filter(([, a]) => a.isFree || a.groupId === groupId));

const AVAILABLE_AUTHORS = '/api/available_authors.json';

/** Gets what is known about every author in an API. */
export async function loadAuthorIndexes(
    db: Database | Transaction,
    /** The URL of its bucket. */
    url: string
): Promise<Map<string, PublishedAuthor>> {
    const rows = await db
        .select({
            id: publications.resourceId,
            merged: publications.merged,
            index: revisions.authorIndex,
            groupId: resources.groupId,
            liveTargets: resources.liveTargets,
        })
        .from(publications)
        .innerJoin(
            resources,
            and(
                eq(resources.kind, publications.kind),
                eq(resources.id, publications.resourceId)
            )
        )
        .leftJoin(revisions, eq(revisions.id, publications.revisionId))
        .where(
            and(
                eq(publications.destination, url),
                eq(publications.kind, 'author')
            )
        );
    return new Map(
        rows.map(({ id, merged, index, groupId, liveTargets }) => [
            id,
            {
                // The CLI only says what the list of authors has. It checks the links between its own authors itself.
                name: index?.name ?? nameIn(merged) ?? id,
                texts: index?.texts ?? [],
                groupId,
                isFree: liveTargets.includes('free'),
            },
        ])
    );
}

function nameIn(merged: Record<string, unknown>): string | undefined {
    const list = merged[AVAILABLE_AUTHORS] as
        { authors?: { name?: string }[] } | undefined;
    return list?.authors?.[0]?.name;
}

export const toTranslationCheck = ({
    language,
    numberOfParts,
    translationOf,
}: AuthorIndexText): AuthorTextTranslationCheck => ({
    language,
    numberOfParts,
    translationOf,
});

function* allTexts(indexes: AuthorIndexes) {
    for (const [authorId, { texts }] of indexes) {
        for (const text of texts) {
            yield { authorId, text };
        }
    }
}

function checkTranslation(indexes: AuthorIndexes, text: AuthorIndexText) {
    const link = text.translationOf;
    if (!link) {
        return null;
    }
    const original = indexes
        .get(link.authorId)
        ?.texts.find((t) => t.id === link.id);
    return checkAuthorTextTranslation(
        toTranslationCheck(text),
        link,
        original && toTranslationCheck(original)
    );
}

/** Finds what an author's files say because of other authors. Links that don't work are left out. */
export function linkAuthor(
    id: string,
    own: AuthorIndex,
    others: AuthorIndexes
): AuthorLinks {
    const indexes = new Map(others).set(id, own);
    const names = [id, ...new Set(own.texts.flatMap((t) => t.credits))]
        .sort()
        .flatMap((credit) => {
            const name = indexes.get(credit)?.name;
            return name === undefined ? [] : [[credit, name]];
        });
    const translations: AuthorLinks['translations'] = {};
    const contributions: AuthorLinks['contributions'] = [];
    for (const { authorId, text } of allTexts(indexes)) {
        const { title, language, date } = text;
        if (
            text.translationOf?.authorId === id &&
            !checkTranslation(indexes, text)
        ) {
            (translations[text.translationOf.id] ??= []).push({
                authorId,
                id: text.id,
                title,
                language,
            });
        }
        if (authorId !== id && text.credits.includes(id)) {
            contributions.push({ authorId, id: text.id, title, date });
        }
    }
    return {
        names: Object.fromEntries(names) as AuthorLinks['names'],
        translated: own.texts
            .filter((t) => t.translationOf && !checkTranslation(indexes, t))
            .map((t) => t.id),
        // In a fixed order, so that the same links always have the same hash.
        translations: Object.fromEntries(
            Object.entries(translations)
                .sort(([a], [b]) => (a < b ? -1 : 1))
                .map(([textId, list]) => [
                    textId,
                    list.sort(compareAuthorTextTranslations),
                ])
        ),
        contributions: contributions.sort(compareTexts),
    };
}

export const hashLinks = (links: AuthorLinks) => hashJson(links);

export interface LinkProblem {
    textId: string;
    message: string;
}

/** Finds the credits and translations that lead to something that isn't in the API. */
export function findLinkProblems(
    { id, groupId }: { id: string; groupId: GroupId },
    own: AuthorIndex,
    others: PublishedAuthors,
    target: PublishTarget
): LinkProblem[] {
    const indexes = new Map<string, AuthorIndex>(others).set(id, own);
    const visible = visibleTo(groupId, others);
    const api = TARGET_NAMES[target];
    return own.texts.flatMap((text) => {
        const missing = text.credits.filter((c) => !indexes.has(c));
        const link = text.translationOf;
        const problem =
            link && link.authorId !== id
                ? checkTranslation(indexes, text)
                : null;
        const name = link ? `${link.authorId}/${link.id}` : '';
        return [
            ...missing.map((credit) => ({
                textId: text.id,
                message: `It credits "${credit}", but there is no such author in the ${api}. Publish the author first. An author.json is enough for that.`,
            })),
            ...(problem
                ? [
                      {
                          textId: text.id,
                          message: `It can’t be a translation of ${name} in the ${api}: ${link && others.has(link.authorId) && !visible.has(link.authorId) ? 'it doesn’t fit to it.' : problem.message}`,
                      },
                  ]
                : []),
        ];
    });
}

/** Finds the texts of other authors that credit this one. */
export const findCreditingTexts = (id: string, others: AuthorIndexes) =>
    [...allTexts(others)]
        .filter(
            ({ authorId, text }) => authorId !== id && text.credits.includes(id)
        )
        .map(({ authorId, text }) => `${authorId}/${text.id}`)
        .sort();

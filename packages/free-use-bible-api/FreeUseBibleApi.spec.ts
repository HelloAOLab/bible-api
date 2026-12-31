import { readFileSync } from 'node:fs';
import { FreeUseBibleApi, VerseReference } from './FreeUseBibleApi.js';
import { pickVerseOfTheDay } from './verseOfTheDay.js';
import type {
    ApiCommentaryBook,
    ApiCommentaryBookChapter,
    ApiDatasetBook,
    ApiDatasetBookChapter,
    ApiDatasetEntityBookChapter,
    ApiSimpleCommentaryBookChapter,
    ApiSimpleTranslationBookChapter,
    ApiSimpleTranslationBookChapterWords,
    ApiTranslationBook,
    ApiTranslationBookChapter,
    ApiTranslationBookChapterAudioTimings,
    ApiTranslationBookChapterWords,
    ChapterVerse,
    SimpleChapterVerse,
    SimpleChapterHebrewSubtitle,
    SimpleTranslationCompleteChapter,
    TranslationCompleteChapter,
} from './types.gen.js';

const operationMethods = {
    GetAvailableTranslations: 'getAvailableTranslations',
    GetTranslationBooks: 'getTranslationBooks',
    GetTranslationBookChapter: 'getTranslationBookChapter',
    GetSimpleTranslationBookChapter: 'getSimpleTranslationBookChapter',
    GetTranslationBookChapterAudioTimings:
        'getTranslationBookChapterAudioTimings',
    GetTranslationBookChapterWords: 'getTranslationBookChapterWords',
    GetSimpleTranslationBookChapterWords:
        'getSimpleTranslationBookChapterWords',
    GetTranslationComplete: 'getCompleteTranslation',
    GetSimpleTranslationComplete: 'getSimpleCompleteTranslation',
    GetCommentaryComplete: 'getCompleteCommentary',
    GetSimpleCommentaryComplete: 'getSimpleCompleteCommentary',
    GetAvailableCommentaries: 'getAvailableCommentaries',
    GetCommentaryBooks: 'getCommentaryBooks',
    GetCommentaryBookChapter: 'getCommentaryBookChapter',
    GetSimpleCommentaryBookChapter: 'getSimpleCommentaryBookChapter',
    GetAvailableDatasets: 'getAvailableDatasets',
    GetDatasetBooks: 'getDatasetBooks',
    GetDatasetBookChapter: 'getDatasetBookChapter',
    GetDatasetPeople: 'getDatasetPeople',
    GetDatasetPerson: 'getDatasetPerson',
    GetDatasetPlaces: 'getDatasetPlaces',
    GetDatasetPlace: 'getDatasetPlace',
    GetDatasetEvents: 'getDatasetEvents',
    GetDatasetEvent: 'getDatasetEvent',
    GetDatasetPeopleGroups: 'getDatasetPeopleGroups',
    GetDatasetPeopleGroup: 'getDatasetPeopleGroup',
    GetDatasetLexicon: 'getDatasetLexicon',
    GetDatasetLexiconEntry: 'getDatasetLexiconEntry',
    GetDatasetVerses: 'getDatasetVerses',
    GetDatasetCategories: 'getDatasetCategories',
    GetDatasetCategory: 'getDatasetCategory',
    GetAvailableAuthors: 'getAvailableAuthors',
    GetAuthorTexts: 'getAuthorTexts',
    GetAuthorTextPart: 'getAuthorTextPart',
    GetAuthorTextPartAudioTimings: 'getAuthorTextPartAudioTimings',
} as const satisfies Record<string, keyof FreeUseBibleApi>;

describe('FreeUseBibleApi', () => {
    let fetchMock: jest.Mock;

    beforeEach(() => {
        fetchMock = jest.fn();
        global.fetch = fetchMock as unknown as typeof fetch;
    });

    it('accepts generated paragraph offsets on simplified Hebrew subtitles', () => {
        const subtitle: SimpleChapterHebrewSubtitle = {
            type: 'hebrew_subtitle',
            text: '',
            footnotes: [],
            paragraphs: [{ offset: 0, style: 'p' }],
        };
        expect(subtitle.paragraphs).toEqual([{ offset: 0, style: 'p' }]);
    });

    afterEach(() => {
        jest.resetAllMocks();
    });

    function jsonResponse(data: unknown, status = 200, statusText = 'OK') {
        return {
            status,
            statusText,
            json: jest.fn().mockResolvedValue(data),
        } as unknown as Response;
    }

    it('requests available translations from the default endpoint', async () => {
        const payload = { translations: [{ id: 'BSB' }] };
        fetchMock.mockResolvedValue(jsonResponse(payload));

        const api = new FreeUseBibleApi();
        const result = await api.getAvailableTranslations();

        expect(result).toEqual(payload);
        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(fetchMock).toHaveBeenCalledWith(
            'https://bible.helloao.org/api/available_translations.json'
        );
    });

    it('has a callable method mapped for every public OpenAPI operation', () => {
        const generatedTypes = readFileSync(
            'packages/free-use-bible-api/types.gen.ts',
            'utf8'
        );
        const operationIds = Array.from(
            generatedTypes.matchAll(/^export type (Get\w+)Data = \{/gm),
            (match) => match[1]
        ).sort();

        expect(operationIds).toEqual(Object.keys(operationMethods).sort());

        const api = new FreeUseBibleApi();
        for (const method of Object.values(operationMethods)) {
            expect(typeof api[method]).toBe('function');
        }
    });

    it('requests author texts and reads timed words', async () => {
        const part = {
            content: [
                {
                    type: 'paragraph',
                    content: ['Grace to you.', { lineBreak: true }],
                },
            ],
        };
        fetchMock
            .mockResolvedValueOnce(jsonResponse({ authors: [] }))
            .mockResolvedValueOnce(jsonResponse({ texts: [] }))
            .mockResolvedValueOnce(jsonResponse(part))
            .mockResolvedValueOnce(jsonResponse({ words: [] }));

        const api = new FreeUseBibleApi();
        await api.getAvailableAuthors();
        await api.getAuthorTexts('grace church');
        const loaded = await api.getAuthorTextPart(
            'gracechurch',
            'easter-2024',
            1
        );
        await api.getAuthorTextPartAudioTimings(
            'gracechurch',
            'easter-2024',
            1,
            'original'
        );

        expect(fetchMock.mock.calls.map((c) => c[0])).toEqual([
            'https://bible.helloao.org/api/available_authors.json',
            'https://bible.helloao.org/api/t/grace%20church/texts.json',
            'https://bible.helloao.org/api/t/gracechurch/easter-2024/1.json',
            'https://bible.helloao.org/api/t/gracechurch/easter-2024/1.original.audioTimings.json',
        ]);

        const timing = {
            block: 0,
            item: 0,
            start: 6,
            end: 8,
            startTime: 0.5,
            endTime: 0.6,
        };
        expect(api.getAuthorTextWordText(loaded, timing)).toBe('to');
        expect(
            api.getAuthorTextWordText(loaded, { ...timing, item: 1 })
        ).toBeNull();
    });

    it('returns commentary-specific response types', async () => {
        fetchMock
            .mockResolvedValueOnce(
                jsonResponse({ commentaries: [{ id: 'matthew_henry' }] })
            )
            .mockResolvedValueOnce(
                jsonResponse({ commentary: { id: 'matthew_henry' }, books: [] })
            )
            .mockResolvedValueOnce(
                jsonResponse({ commentary: { id: 'matthew_henry' } })
            );

        const api = new FreeUseBibleApi();
        const available = await api.getAvailableCommentaries();
        const books = await api.getCommentaryBooks('matthew_henry');
        const chapter = await api.getCommentaryBookChapter(
            'matthew_henry',
            'GEN',
            1
        );

        expect(available.commentaries[0].id).toBe('matthew_henry');
        expect(books.commentary.id).toBe('matthew_henry');
        expect(chapter.commentary.id).toBe('matthew_henry');
    });

    it('builds encoded chapter URLs and supports endpoint override per call', async () => {
        const payload = { chapter: { number: 1 } };
        fetchMock.mockResolvedValue(jsonResponse(payload));

        const api = new FreeUseBibleApi();
        await api.getTranslationBookChapter(
            'My Translation',
            'GEN/Intro',
            '1',
            'https://example.com/base/'
        );

        expect(fetchMock).toHaveBeenCalledWith(
            'https://example.com/base/api/My%20Translation/GEN%2FIntro/1.json'
        );
    });

    it('gets typed audio timings with independently encoded path segments', async () => {
        const payload: ApiTranslationBookChapterAudioTimings = {
            translationId: 'My Translation',
            bookId: 'GEN/Intro',
            chapterNumber: 1,
            reader: 'Reader / One',
            audioLink: '/audio.mp3',
            thisChapterLink: '/api/chapter.json',
            nextChapterLink: null,
            previousChapterLink: null,
            thisChapterAudioTimingsLink: '/api/timings.json',
            nextChapterAudioTimingsLink: null,
            previousChapterAudioTimingsLink: null,
            verses: [0, 4.2],
        };
        fetchMock.mockResolvedValue(jsonResponse(payload));

        const api = new FreeUseBibleApi();
        const result = await api.getTranslationBookChapterAudioTimings(
            'My Translation',
            'GEN/Intro',
            '1/2',
            'Reader / One',
            'https://example.com/base/'
        );

        expect(result.verses).toEqual([0, 4.2]);
        expect(result).toBe(payload);
        expect(fetchMock).toHaveBeenCalledWith(
            'https://example.com/base/api/My%20Translation/GEN%2FIntro/1%2F2.Reader%20%2F%20One.audioTimings.json'
        );
    });

    it('caches repeated requests by default', async () => {
        const payload = { translations: [{ id: 'KJV' }] };
        fetchMock.mockResolvedValue(jsonResponse(payload));

        const api = new FreeUseBibleApi();
        const [first, second] = await Promise.all([
            api.getAvailableTranslations(),
            api.getAvailableTranslations(),
        ]);

        expect(first).toEqual(payload);
        expect(second).toEqual(payload);
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('disables cache when useCache is false', async () => {
        fetchMock
            .mockResolvedValueOnce(
                jsonResponse({ translations: [{ id: 'A' }] })
            )
            .mockResolvedValueOnce(
                jsonResponse({ translations: [{ id: 'B' }] })
            );

        const api = new FreeUseBibleApi({ useCache: false });
        await api.getAvailableTranslations();
        await api.getAvailableTranslations();

        expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it('does not cache complete translation responses', async () => {
        fetchMock
            .mockResolvedValueOnce(jsonResponse({ books: [] }))
            .mockResolvedValueOnce(jsonResponse({ books: [] }));

        const api = new FreeUseBibleApi();
        await api.getCompleteTranslation('BSB');
        await api.getCompleteTranslation('BSB');

        expect(fetchMock).toHaveBeenCalledTimes(2);
        expect(fetchMock).toHaveBeenNthCalledWith(
            1,
            'https://bible.helloao.org/api/BSB/complete.json'
        );
    });

    it('does not cache complete commentary responses', async () => {
        fetchMock
            .mockResolvedValueOnce(jsonResponse({ books: [], profiles: [] }))
            .mockResolvedValueOnce(jsonResponse({ books: [], profiles: [] }))
            .mockResolvedValueOnce(jsonResponse({ books: [], profiles: [] }))
            .mockResolvedValueOnce(jsonResponse({ books: [], profiles: [] }));

        const api = new FreeUseBibleApi();
        await api.getCompleteCommentary('tyndale');
        await api.getCompleteCommentary('tyndale');
        await api.getSimpleCompleteCommentary('tyndale');
        await api.getSimpleCompleteCommentary('tyndale');

        expect(fetchMock).toHaveBeenCalledTimes(4);
        expect(fetchMock).toHaveBeenNthCalledWith(
            1,
            'https://bible.helloao.org/api/c/tyndale/complete.json'
        );
        expect(fetchMock).toHaveBeenNthCalledWith(
            3,
            'https://bible.helloao.org/api/c/tyndale/complete.simple.json'
        );
    });

    it('throws on non-2xx responses and retries after a failure', async () => {
        fetchMock
            .mockResolvedValueOnce(
                jsonResponse({ message: 'fail' }, 500, 'Server Error')
            )
            .mockResolvedValueOnce(
                jsonResponse({ translations: [{ id: 'OK' }] })
            );

        const api = new FreeUseBibleApi();

        await expect(api.getAvailableTranslations()).rejects.toThrow(
            'Failed request to https://bible.helloao.org/api/available_translations.json. Status: 500 Server Error'
        );

        const retry = await api.getAvailableTranslations();
        expect(retry.translations[0].id).toBe('OK');
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it('gets next and previous chapters when links are present', async () => {
        const nextPayload = { chapter: { number: 2 } };
        const prevPayload = { chapter: { number: 1 } };
        fetchMock
            .mockResolvedValueOnce(jsonResponse(nextPayload))
            .mockResolvedValueOnce(jsonResponse(prevPayload));

        const api = new FreeUseBibleApi();
        const chapter = {
            nextChapterApiLink: 'https://bible.helloao.org/api/BSB/GEN/2.json',
            previousChapterApiLink:
                'https://bible.helloao.org/api/BSB/GEN/1.json',
        } as ApiTranslationBookChapter;

        const next = await api.getNextChapter(chapter);
        const prev = await api.getPreviousChapter(chapter);

        expect(next).toEqual(nextPayload);
        expect(prev).toEqual(prevPayload);
        expect(fetchMock).toHaveBeenNthCalledWith(
            1,
            'https://bible.helloao.org/api/BSB/GEN/2.json'
        );
        expect(fetchMock).toHaveBeenNthCalledWith(
            2,
            'https://bible.helloao.org/api/BSB/GEN/1.json'
        );
    });

    it('returns null for next/previous chapter when links are missing', async () => {
        const api = new FreeUseBibleApi();
        const chapter = {
            nextChapterApiLink: null,
            previousChapterApiLink: null,
        } as ApiDatasetBookChapter;

        await expect(api.getNextChapter(chapter)).resolves.toBeNull();
        await expect(api.getPreviousChapter(chapter)).resolves.toBeNull();
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('gets first and last chapter for translation books', async () => {
        const firstPayload = { chapter: { number: 1 } };
        const lastPayload = { chapter: { number: 50 } };
        fetchMock
            .mockResolvedValueOnce(jsonResponse(firstPayload))
            .mockResolvedValueOnce(jsonResponse(lastPayload));

        const api = new FreeUseBibleApi();
        const book = {
            firstChapterApiLink: 'https://bible.helloao.org/api/BSB/GEN/1.json',
            lastChapterApiLink: 'https://bible.helloao.org/api/BSB/GEN/50.json',
        } as ApiTranslationBook;

        const first = await api.getFirstChapter(book);
        const last = await api.getLastChapter(book);

        expect(first).toEqual(firstPayload);
        expect(last).toEqual(lastPayload);
    });

    it('returns null first/last chapter for commentary books with no chapters', async () => {
        const api = new FreeUseBibleApi();
        const book = {
            firstChapterApiLink: null,
            lastChapterApiLink: null,
        } as ApiCommentaryBook;

        await expect(api.getFirstChapter(book)).resolves.toBeNull();
        await expect(api.getLastChapter(book)).resolves.toBeNull();
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('gets first and last chapter for dataset books', async () => {
        const firstPayload = { chapter: { number: 1 } };
        const lastPayload = { chapter: { number: 10 } };
        fetchMock
            .mockResolvedValueOnce(jsonResponse(firstPayload))
            .mockResolvedValueOnce(jsonResponse(lastPayload));

        const api = new FreeUseBibleApi();
        const book = {
            firstChapterApiLink:
                'https://bible.helloao.org/api/d/cross_refs/JHN/1.json',
            lastChapterApiLink:
                'https://bible.helloao.org/api/d/cross_refs/JHN/10.json',
        } as ApiDatasetBook;

        const first = await api.getFirstChapter(book);
        const last = await api.getLastChapter(book);

        expect(first).toEqual(firstPayload);
        expect(last).toEqual(lastPayload);
    });

    it('preserves entity chapter fields through dataset navigation', async () => {
        const entityPayload = {
            chapter: { number: 2, people: [], places: [], events: [] },
            numberOfPeople: 3,
            numberOfPlaces: 2,
            numberOfEvents: 1,
        };
        fetchMock.mockResolvedValue(jsonResponse(entityPayload));

        const api = new FreeUseBibleApi({ useCache: false });
        const chapter = {
            nextChapterApiLink: '/api/d/theographic/GEN/2.json',
            previousChapterApiLink: '/api/d/theographic/GEN/1.json',
        } as ApiDatasetEntityBookChapter;
        const book = {
            firstChapterApiLink: '/api/d/theographic/GEN/1.json',
            lastChapterApiLink: '/api/d/theographic/GEN/50.json',
        } as ApiDatasetBook;

        const results = await Promise.all([
            api.getNextChapter(chapter),
            api.getPreviousChapter(chapter),
            api.getFirstChapter(book),
            api.getLastChapter(book),
        ]);

        for (const result of results) {
            expect(result).not.toBeNull();
            if (!result || !('numberOfPeople' in result)) {
                throw new Error('Expected an entity dataset chapter');
            }
            expect(result.numberOfPeople).toBe(3);
            expect(result.chapter.people).toEqual([]);
        }
        expect(fetchMock).toHaveBeenCalledTimes(4);
    });

    it('gets an entity chapter through getDatasetBookChapter', async () => {
        const payload = {
            chapter: {
                number: 1,
                people: [
                    {
                        id: 'god_1324',
                        name: 'God',
                        isProperName: true,
                        gender: 'Male',
                        apiLink: '/api/d/theographic/people/god_1324.json',
                        verses: [1, 3, 5],
                    },
                ],
                places: [],
                events: [],
            },
            numberOfPeople: 1,
            numberOfPlaces: 0,
            numberOfEvents: 0,
        };
        fetchMock.mockResolvedValue(jsonResponse(payload));

        const api = new FreeUseBibleApi();

        const chapter = await api.getDatasetBookChapter(
            'theographic',
            'GEN',
            1
        );

        expect(chapter).toEqual(payload);
        expect(fetchMock).toHaveBeenCalledWith(
            'https://bible.helloao.org/api/d/theographic/GEN/1.json'
        );
    });

    it('gets dataset entity lists using dedicated methods', async () => {
        const peoplePayload = { people: [{ id: 'paul_2479' }] };
        const placesPayload = { places: [{ id: 'jerusalem_636' }] };
        const eventsPayload = { events: [{ id: 'saul-is-converted_326' }] };
        const groupsPayload = { groups: [{ id: 'tribe-of-benjamin' }] };
        fetchMock
            .mockResolvedValueOnce(jsonResponse(peoplePayload))
            .mockResolvedValueOnce(jsonResponse(placesPayload))
            .mockResolvedValueOnce(jsonResponse(eventsPayload))
            .mockResolvedValueOnce(jsonResponse(groupsPayload));

        const api = new FreeUseBibleApi();

        const people = await api.getDatasetPeople('theographic');
        const places = await api.getDatasetPlaces('theographic');
        const events = await api.getDatasetEvents('theographic');
        const groups = await api.getDatasetPeopleGroups('theographic');

        expect(people).toEqual(peoplePayload);
        expect(places).toEqual(placesPayload);
        expect(events).toEqual(eventsPayload);
        expect(groups).toEqual(groupsPayload);
        expect(fetchMock).toHaveBeenNthCalledWith(
            1,
            'https://bible.helloao.org/api/d/theographic/people.json'
        );
        expect(fetchMock).toHaveBeenNthCalledWith(
            2,
            'https://bible.helloao.org/api/d/theographic/places.json'
        );
        expect(fetchMock).toHaveBeenNthCalledWith(
            3,
            'https://bible.helloao.org/api/d/theographic/events.json'
        );
        expect(fetchMock).toHaveBeenNthCalledWith(
            4,
            'https://bible.helloao.org/api/d/theographic/groups.json'
        );
    });

    it('gets individual dataset entities using dedicated methods', async () => {
        const personPayload = { person: { id: 'paul_2479' } };
        const placePayload = { place: { id: 'jerusalem_636' } };
        const eventPayload = { event: { id: 'saul-is-converted_326' } };
        const groupPayload = { group: { id: 'tribe-of-benjamin' } };
        fetchMock
            .mockResolvedValueOnce(jsonResponse(personPayload))
            .mockResolvedValueOnce(jsonResponse(placePayload))
            .mockResolvedValueOnce(jsonResponse(eventPayload))
            .mockResolvedValueOnce(jsonResponse(groupPayload));

        const api = new FreeUseBibleApi();

        const person = await api.getDatasetPerson('theographic', 'paul_2479');
        const place = await api.getDatasetPlace('theographic', 'jerusalem_636');
        const event = await api.getDatasetEvent(
            'theographic',
            'saul-is-converted_326'
        );
        const group = await api.getDatasetPeopleGroup(
            'theographic',
            'tribe-of-benjamin'
        );

        expect(person).toEqual(personPayload);
        expect(place).toEqual(placePayload);
        expect(event).toEqual(eventPayload);
        expect(group).toEqual(groupPayload);
        expect(fetchMock).toHaveBeenNthCalledWith(
            1,
            'https://bible.helloao.org/api/d/theographic/people/paul_2479.json'
        );
        expect(fetchMock).toHaveBeenNthCalledWith(
            2,
            'https://bible.helloao.org/api/d/theographic/places/jerusalem_636.json'
        );
        expect(fetchMock).toHaveBeenNthCalledWith(
            3,
            'https://bible.helloao.org/api/d/theographic/events/saul-is-converted_326.json'
        );
        expect(fetchMock).toHaveBeenNthCalledWith(
            4,
            'https://bible.helloao.org/api/d/theographic/groups/tribe-of-benjamin.json'
        );
    });

    it('gets the lexicon list and individual lexicon entries', async () => {
        const listPayload = {
            lexicon: [{ id: 'H0430', language: 'hebrew', name: 'אֱלֹהִים' }],
        };
        const entryPayload = {
            entry: {
                id: 'H0430',
                language: 'hebrew',
                senses: [{ id: 'H0430G', lemma: 'אֱלֹהִים' }],
            },
            thisLexiconEntryApiLink:
                '/api/d/stepbible-lexicon/lexicon/H0430.json',
        };
        fetchMock
            .mockResolvedValueOnce(jsonResponse(listPayload))
            .mockResolvedValueOnce(jsonResponse(entryPayload));

        const api = new FreeUseBibleApi();

        const list = await api.getDatasetLexicon('stepbible-lexicon');
        const entry = await api.getDatasetLexiconEntry(
            'stepbible-lexicon',
            'H0430'
        );

        expect(list).toEqual(listPayload);
        expect(entry).toEqual({
            ...entryPayload,
            entry: {
                ...entryPayload.entry,
                senses: [{ id: 'H0430G', lemma: 'אֱלֹהִים', pronunciation: null }],
            },
        });
        expect(api.getPronunciationUrl(entry.entry.senses[0])).toBeNull();
        expect(fetchMock).toHaveBeenNthCalledWith(
            1,
            'https://bible.helloao.org/api/d/stepbible-lexicon/lexicon.json'
        );
        expect(fetchMock).toHaveBeenNthCalledWith(
            2,
            'https://bible.helloao.org/api/d/stepbible-lexicon/lexicon/H0430.json'
        );
    });

    it('resolves available recordings against the API origin without fetching audio', async () => {
        const pronunciation = {
            audioLink: '/api/audio/lexicon/v1/H2530A.mp3',
            source: 'Hinneh / Love Jesus Software',
            tradition: 'israeliHebrew',
        };
        fetchMock.mockResolvedValueOnce(
            jsonResponse({
                entry: {
                    senses: [
                        { id: 'H2530A', pronunciation },
                        { id: 'H2530B', pronunciation: null },
                    ],
                },
            })
        );
        const api = new FreeUseBibleApi({
            endpoint: 'https://example.org/bible/',
        });
        const { entry } = await api.getDatasetLexiconEntry(
            'stepbible-lexicon',
            'H2530'
        );
        const [recorded, silent] = entry.senses;
        expect(recorded.pronunciation).toEqual(pronunciation);
        expect(api.getPronunciationUrl(recorded)).toBe(
            'https://example.org/api/audio/lexicon/v1/H2530A.mp3'
        );
        expect(
            api.getPronunciationUrl(recorded, 'https://mirror.example/')
        ).toBe('https://mirror.example/api/audio/lexicon/v1/H2530A.mp3');
        expect(silent.pronunciation).toBeNull();
        expect(api.getPronunciationUrl(silent)).toBeNull();
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('gets every verse in a dataset', async () => {
        const payload = {
            verses: [
                {
                    book: 'PRO',
                    chapter: 3,
                    verse: 5,
                    endVerse: 6,
                    categories: ['faith', 'guidance', 'wisdom'],
                },
            ],
        };
        fetchMock.mockResolvedValueOnce(jsonResponse(payload));

        const api = new FreeUseBibleApi();
        const verses = await api.getDatasetVerses('verse-of-the-day');

        expect(verses).toEqual(payload);
        expect(fetchMock).toHaveBeenCalledWith(
            'https://bible.helloao.org/api/d/verse-of-the-day/verses.json'
        );
    });

    it('gets the verse of the day from the verse list', async () => {
        const payload = {
            verses: [
                { book: 'PSA', chapter: 23, verse: 1, categories: ['comfort'] },
                { book: 'JHN', chapter: 3, verse: 16, categories: ['love'] },
                { book: 'ROM', chapter: 8, verse: 28, categories: ['hope'] },
            ],
        };
        fetchMock.mockResolvedValue(jsonResponse(payload));

        const api = new FreeUseBibleApi();
        const verse = await api.getVerseOfTheDay('2926-01-01');
        const hope = await api.getVerseOfTheDay('2926-01-01', {
            category: 'hope',
        });

        expect(verse).toBe(pickVerseOfTheDay(payload.verses, '2926-01-01'));
        expect(hope).toEqual(payload.verses[2]);
        expect(fetchMock).toHaveBeenCalledWith(
            'https://bible.helloao.org/api/d/verse-of-the-day/verses.json'
        );
        // The verse list is cached, so it's only downloaded once.
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('gets the category list and individual categories', async () => {
        const listPayload = {
            categories: [
                {
                    id: 'hope',
                    name: 'Hope',
                    numberOfVerses: 30,
                    apiLink: '/api/d/verse-of-the-day/categories/hope.json',
                },
            ],
        };
        const categoryPayload = {
            category: {
                id: 'hope',
                name: 'Hope',
                verses: [{ book: 'JER', chapter: 29, verse: 11 }],
            },
            thisCategoryApiLink: '/api/d/verse-of-the-day/categories/hope.json',
        };
        fetchMock
            .mockResolvedValueOnce(jsonResponse(listPayload))
            .mockResolvedValueOnce(jsonResponse(categoryPayload));

        const api = new FreeUseBibleApi();

        const list = await api.getDatasetCategories('verse-of-the-day');
        const category = await api.getDatasetCategory(
            'verse-of-the-day',
            'hope'
        );

        expect(list).toEqual(listPayload);
        expect(category).toEqual(categoryPayload);
        expect(fetchMock).toHaveBeenNthCalledWith(
            1,
            'https://bible.helloao.org/api/d/verse-of-the-day/categories.json'
        );
        expect(fetchMock).toHaveBeenNthCalledWith(
            2,
            'https://bible.helloao.org/api/d/verse-of-the-day/categories/hope.json'
        );
    });

    it('gets a commentary chapter and dataset chapter using dedicated methods', async () => {
        const commentaryPayload = { chapter: { number: 1 } };
        const datasetPayload = { chapter: { number: 3 } };
        fetchMock
            .mockResolvedValueOnce(jsonResponse(commentaryPayload))
            .mockResolvedValueOnce(jsonResponse(datasetPayload));

        const api = new FreeUseBibleApi();

        const commentary = await api.getCommentaryBookChapter(
            'matthew_henry',
            'GEN',
            1
        );
        const dataset = await api.getDatasetBookChapter('cross_refs', 'JHN', 3);

        expect(commentary).toEqual(
            commentaryPayload as ApiCommentaryBookChapter
        );
        expect(dataset).toEqual(datasetPayload as ApiDatasetBookChapter);
        expect(fetchMock).toHaveBeenNthCalledWith(
            1,
            'https://bible.helloao.org/api/c/matthew_henry/GEN/1.json'
        );
        expect(fetchMock).toHaveBeenNthCalledWith(
            2,
            'https://bible.helloao.org/api/d/cross_refs/JHN/3.json'
        );
    });

    it('getVerseText concatenates string parts', () => {
        const api = new FreeUseBibleApi();
        const verse = {
            type: 'verse',
            number: 1,
            content: ['In ', 'the ', 'beginning'],
        } as ChapterVerse;

        const text = api.getVerseText(verse);
        expect(text).toBe('In the beginning');
    });

    it('getVerseText supports formatted text parts', () => {
        const api = new FreeUseBibleApi();
        const verse = {
            type: 'verse',
            number: 1,
            content: ['Hello ', { text: 'world', wordsOfJesus: true }, '!'],
        } as ChapterVerse;

        const text = api.getVerseText(verse);
        expect(text).toBe('Hello world!');
    });

    it('getVerseText adds new lines for line breaks', () => {
        const api = new FreeUseBibleApi();
        const verse = {
            type: 'verse',
            number: 1,
            content: ['Line 1', { lineBreak: true }, 'Line 2'],
        } as ChapterVerse;

        const text = api.getVerseText(verse);
        expect(text).toBe('Line 1\nLine 2');
    });

    it('getVerseText renders poem formatted text on separate indented lines', () => {
        const api = new FreeUseBibleApi();
        const verse = {
            type: 'verse',
            number: 1,
            content: [
                'Prelude',
                { text: 'Poem line one', poem: 1 },
                { text: 'Poem line two', poem: 2 },
            ],
        } as ChapterVerse;

        const text = api.getVerseText(verse);
        expect(text).toBe('Prelude\n\tPoem line one\n\t\tPoem line two');
    });

    it('getVerseText renders proper spacing between notes', () => {
        const api = new FreeUseBibleApi();
        const verse = {
            type: 'verse',
            number: 1,
            content: [
                'And God said, “Let there be an expanse',
                {
                    noteId: 2,
                },
                'between the waters, to separate the waters from the waters.”',
            ],
        } as ChapterVerse;

        const text = api.getVerseText(verse);
        expect(text).toBe(
            'And God said, “Let there be an expanse between the waters, to separate the waters from the waters.”'
        );
    });

    const getChapterVerseTextBook: ApiTranslationBook = {
        id: 'GEN',
        name: 'Genesis',
        commonName: 'Genesis',
        title: null,
        order: 1,
        numberOfChapters: 50,
        totalNumberOfVerses: 1533,
        firstChapterApiLink: 'https://bible.helloao.org/api/BSB/GEN/1.json',
        firstChapterReference: {
            translationId: 'BSB',
            book: 'GEN',
            chapter: 1,
        },
        lastChapterApiLink: 'https://bible.helloao.org/api/BSB/GEN/50.json',
        lastChapterReference: {
            translationId: 'BSB',
            book: 'GEN',
            chapter: 50,
        },
        firstChapterNumber: 1,
        lastChapterNumber: 50,
    };

    it('getChapterVerseText includes verse numbers by default', () => {
        const api = new FreeUseBibleApi();
        const chapter = {
            book: getChapterVerseTextBook,
            chapter: {
                number: 1,
                content: [
                    {
                        type: 'verse',
                        number: 1,
                        content: ['In the beginning'],
                    },
                    {
                        type: 'verse',
                        number: 2,
                        content: ['And the earth was formless'],
                    },
                ],
            },
        } as ApiTranslationBookChapter;

        const text = api.getChapterVerseText(chapter);
        expect(text).toBe(
            'Genesis 1\n[1] In the beginning [2] And the earth was formless'
        );
    });

    it('getChapterVerseText omits verse numbers when requested', () => {
        const api = new FreeUseBibleApi();
        const chapter = {
            book: getChapterVerseTextBook,
            chapter: {
                number: 1,
                content: [
                    {
                        type: 'verse',
                        number: 3,
                        content: ['Then God said'],
                    },
                ],
            },
        } as ApiTranslationBookChapter;

        const text = api.getChapterVerseText(chapter, {
            omitVerseNumbers: true,
        });
        expect(text).toBe('Genesis 1\nThen God said');
    });

    it('getChapterVerseText ignores non-verse chapter content', () => {
        const api = new FreeUseBibleApi();
        const chapter = {
            book: getChapterVerseTextBook,
            chapter: {
                number: 1,
                content: [
                    {
                        type: 'heading',
                        content: ['The Creation'],
                    },
                    {
                        type: 'line_break',
                    },
                    {
                        type: 'verse',
                        number: 1,
                        content: ['In the beginning'],
                    },
                ],
            },
        } as ApiTranslationBookChapter;

        const text = api.getChapterVerseText(chapter);
        expect(text).toBe('Genesis 1\n[1] In the beginning');
    });

    it('getChapterVerseText keeps per-verse formatting from getVerseText', () => {
        const api = new FreeUseBibleApi();
        const chapter = {
            book: getChapterVerseTextBook,
            chapter: {
                number: 1,
                content: [
                    {
                        type: 'verse',
                        number: 1,
                        content: [
                            'Prelude',
                            { text: 'Poem line one', poem: 1 },
                            { lineBreak: true },
                            'End',
                        ],
                    },
                ],
            },
        } as ApiTranslationBookChapter;

        const text = api.getChapterVerseText(chapter);
        expect(text).toBe('Genesis 1\n[1] Prelude\n\tPoem line one\nEnd');
    });

    it('getChapterVerseText renders line_break objects', () => {
        const api = new FreeUseBibleApi();
        const chapter = {
            book: getChapterVerseTextBook,
            chapter: {
                number: 1,
                content: [
                    {
                        type: 'verse',
                        number: 1,
                        content: ['First line'],
                    },
                    {
                        type: 'line_break',
                    },
                    {
                        type: 'verse',
                        number: 2,
                        content: ['Second line'],
                    },
                ],
            },
        } as ApiTranslationBookChapter;

        const text = api.getChapterVerseText(chapter);
        expect(text).toBe('Genesis 1\n[1] First line\n[2] Second line');
    });

    it('getChapterVerseText omits reference when requested', () => {
        const api = new FreeUseBibleApi();
        const chapter = {
            book: getChapterVerseTextBook,
            chapter: {
                number: 1,
                content: [
                    {
                        type: 'verse',
                        number: 1,
                        content: ['First line'],
                    },
                    {
                        type: 'line_break',
                    },
                    {
                        type: 'verse',
                        number: 2,
                        content: ['Second line'],
                    },
                ],
            },
        } as ApiTranslationBookChapter;

        const text = api.getChapterVerseText(chapter, { omitReference: true });
        expect(text).toBe('[1] First line\n[2] Second line');
    });

    it('getChapterVerseText omits both reference and verse numbers when requested', () => {
        const api = new FreeUseBibleApi();
        const chapter = {
            book: getChapterVerseTextBook,
            chapter: {
                number: 1,
                content: [
                    {
                        type: 'verse',
                        number: 1,
                        content: ['First line'],
                    },
                    {
                        type: 'line_break',
                    },
                    {
                        type: 'verse',
                        number: 2,
                        content: ['Second line'],
                    },
                ],
            },
        } as ApiTranslationBookChapter;

        const text = api.getChapterVerseText(chapter, {
            omitReference: true,
            omitVerseNumbers: true,
        });
        expect(text).toBe('First line\nSecond line');
    });

    const formatReferenceBook = {
        id: 'GEN',
        name: 'Genesis',
        commonName: 'Genesis',
        title: null,
        order: 1,
        numberOfChapters: 50,
        totalNumberOfVerses: 1533,
    } as ApiTranslationBook;

    const formatReferenceTestCases: [string, VerseReference, string][] = [
        [
            'formats a simple verse reference',
            {
                chapter: 1,
                verse: 1,
            },
            'Genesis 1:1',
        ],
        [
            'formats a verse reference with an end verse',
            {
                chapter: 1,
                verse: 3,
                endVerse: 5,
            },
            'Genesis 1:3-5',
        ],
        [
            'formats a verse reference with only a chapter',
            {
                chapter: 2,
            },
            'Genesis 2',
        ],
        [
            'formats a verse reference with a chapter range',
            {
                chapter: 2,
                endChapter: 3,
            },
            'Genesis 2-3',
        ],
        [
            'prefers endChapter over endVerse when both are present',
            {
                chapter: 2,
                endChapter: 3,
                verse: 6,
                endVerse: 5,
            },
            'Genesis 2-3',
        ],
    ];

    it('formatReference should format a verse reference correctly', () => {
        const api = new FreeUseBibleApi();

        const reference: VerseReference = {
            chapter: 1,
            verse: 3,
            endVerse: 5,
        };

        const formatted = api.formatReference(formatReferenceBook, reference);
        expect(formatted).toBe('Genesis 1:3-5');
    });

    it.each(formatReferenceTestCases)(
        'formatReference %s',
        (_description, reference, expected) => {
            const api = new FreeUseBibleApi();
            const formatted = api.formatReference(
                formatReferenceBook,
                reference
            );
            expect(formatted).toBe(expected);
        }
    );

    // In the beginning was the Word
    // 0  3   7             21  25
    const wordsVerse = {
        type: 'verse',
        number: 1,
        content: ['In the beginning was the Word'],
    } as ChapterVerse;

    const wordsPayload = {
        translationId: 'engwebp',
        bookId: 'JHN',
        chapterNumber: 1,
        verses: {
            '1': [
                { contentIndex: 0, start: 0, end: 2, strongs: ['G1722'] },
                { contentIndex: 0, start: 3, end: 6, strongs: ['G1722'] },
                { contentIndex: 0, start: 7, end: 16, strongs: ['G0746'] },
            ],
        },
    } as unknown as ApiTranslationBookChapterWords;

    it('requests the words for a chapter', async () => {
        fetchMock.mockResolvedValue(jsonResponse(wordsPayload));

        const api = new FreeUseBibleApi();
        const result = await api.getTranslationBookChapterWords(
            'engwebp',
            'JHN',
            1
        );

        expect(result).toEqual(wordsPayload);
        expect(fetchMock).toHaveBeenCalledWith(
            'https://bible.helloao.org/api/engwebp/JHN/1.words.json'
        );
    });

    it('builds encoded words URLs and supports endpoint override per call', async () => {
        fetchMock.mockResolvedValue(jsonResponse(wordsPayload));

        const api = new FreeUseBibleApi();
        await api.getTranslationBookChapterWords(
            'My Translation',
            'GEN/Intro',
            '1',
            'https://example.com/base/'
        );

        expect(fetchMock).toHaveBeenCalledWith(
            'https://example.com/base/api/My%20Translation/GEN%2FIntro/1.words.json'
        );
    });

    it('gets the words for a chapter by following its words link', async () => {
        fetchMock.mockResolvedValue(jsonResponse(wordsPayload));

        const api = new FreeUseBibleApi();
        const chapter = {
            thisChapterWordsLink:
                'https://bible.helloao.org/api/engwebp/JHN/1.words.json',
        } as ApiTranslationBookChapter;

        const words = await api.getChapterWords(chapter);

        expect(words).toEqual(wordsPayload);
        expect(fetchMock).toHaveBeenCalledWith(
            'https://bible.helloao.org/api/engwebp/JHN/1.words.json'
        );
    });

    it('returns null words for chapters that have no annotations', async () => {
        const api = new FreeUseBibleApi();
        const chapter = {} as ApiTranslationBookChapter;

        await expect(api.getChapterWords(chapter)).resolves.toBeNull();
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('gets the words for a complete translation chapter by following its words link', async () => {
        fetchMock.mockResolvedValue(jsonResponse(wordsPayload));

        const api = new FreeUseBibleApi();
        const chapter = {
            thisChapterWordsLink:
                'https://bible.helloao.org/api/engwebp/JHN/1.words.json',
        } as TranslationCompleteChapter;

        const words = await api.getChapterWords(chapter);

        expect(words).toEqual(wordsPayload);
        expect(fetchMock).toHaveBeenCalledWith(
            'https://bible.helloao.org/api/engwebp/JHN/1.words.json'
        );
    });

    it('returns null words for complete translation chapters that have no annotations', async () => {
        const api = new FreeUseBibleApi();
        const chapter = {} as TranslationCompleteChapter;

        await expect(api.getChapterWords(chapter)).resolves.toBeNull();
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('getWordText slices the annotated word out of a string', () => {
        const api = new FreeUseBibleApi();

        expect(
            api.getWordText(wordsVerse, {
                contentIndex: 0,
                start: 7,
                end: 16,
            })
        ).toBe('beginning');
    });

    it('getWordText slices the annotated word out of formatted text', () => {
        const api = new FreeUseBibleApi();
        const verse = {
            type: 'verse',
            number: 38,
            content: [
                'Jesus said,',
                { text: '“What are you looking for?”', wordsOfJesus: true },
            ],
        } as ChapterVerse;

        expect(
            api.getWordText(verse, { contentIndex: 1, start: 1, end: 5 })
        ).toBe('What');
    });

    it('getWordText returns an empty string for content that has no text', () => {
        const api = new FreeUseBibleApi();
        const verse = {
            type: 'verse',
            number: 1,
            content: [{ noteId: 2 }, { lineBreak: true }],
        } as ChapterVerse;

        expect(
            api.getWordText(verse, { contentIndex: 0, start: 0, end: 2 })
        ).toBe('');
        expect(
            api.getWordText(verse, { contentIndex: 1, start: 0, end: 2 })
        ).toBe('');
        expect(
            api.getWordText(verse, { contentIndex: 5, start: 0, end: 2 })
        ).toBe('');
    });

    it('getVerseWords pairs each annotation with its text', () => {
        const api = new FreeUseBibleApi();

        expect(api.getVerseWords(wordsVerse, wordsPayload)).toEqual([
            {
                contentIndex: 0,
                start: 0,
                end: 2,
                strongs: ['G1722'],
                text: 'In',
            },
            {
                contentIndex: 0,
                start: 3,
                end: 6,
                strongs: ['G1722'],
                text: 'the',
            },
            {
                contentIndex: 0,
                start: 7,
                end: 16,
                strongs: ['G0746'],
                text: 'beginning',
            },
        ]);
    });

    it('getVerseWords returns an empty list for verses with no annotations', () => {
        const api = new FreeUseBibleApi();
        const verse = {
            type: 'verse',
            number: 2,
            content: ['The same was in the beginning with God.'],
        } as ChapterVerse;

        expect(api.getVerseWords(verse, wordsPayload)).toEqual([]);
    });

    it('requests a simplified translation chapter from the default endpoint', async () => {
        const payload = { chapter: { number: 1 } };
        fetchMock.mockResolvedValue(jsonResponse(payload));

        const api = new FreeUseBibleApi();
        const result = await api.getSimpleTranslationBookChapter(
            'BSB',
            'GEN',
            1
        );

        expect(result).toEqual(payload);
        expect(fetchMock).toHaveBeenCalledWith(
            'https://bible.helloao.org/api/BSB/GEN/1.simple.json'
        );
    });

    it('builds encoded simplified chapter URLs and supports endpoint override per call', async () => {
        const payload = { chapter: { number: 1 } };
        fetchMock.mockResolvedValue(jsonResponse(payload));

        const api = new FreeUseBibleApi();
        await api.getSimpleTranslationBookChapter(
            'My Translation',
            'GEN/Intro',
            '1',
            'https://example.com/base/'
        );

        expect(fetchMock).toHaveBeenCalledWith(
            'https://example.com/base/api/My%20Translation/GEN%2FIntro/1.simple.json'
        );
    });

    it('requests the simplified words for a chapter', async () => {
        const payload = { verses: {} };
        fetchMock.mockResolvedValue(jsonResponse(payload));

        const api = new FreeUseBibleApi();
        const result = await api.getSimpleTranslationBookChapterWords(
            'engwebp',
            'JHN',
            1
        );

        expect(result).toEqual(payload);
        expect(fetchMock).toHaveBeenCalledWith(
            'https://bible.helloao.org/api/engwebp/JHN/1.words.simple.json'
        );
    });

    it('gets a simplified commentary chapter using the dedicated method', async () => {
        const payload = { chapter: { number: 1 } };
        fetchMock.mockResolvedValue(jsonResponse(payload));

        const api = new FreeUseBibleApi();
        const result = await api.getSimpleCommentaryBookChapter(
            'matthew_henry',
            'GEN',
            1
        );

        expect(result).toEqual(payload);
        expect(fetchMock).toHaveBeenCalledWith(
            'https://bible.helloao.org/api/c/matthew_henry/GEN/1.simple.json'
        );
    });

    it('does not cache simplified complete translation responses', async () => {
        fetchMock
            .mockResolvedValueOnce(jsonResponse({ books: [] }))
            .mockResolvedValueOnce(jsonResponse({ books: [] }));

        const api = new FreeUseBibleApi();
        await api.getSimpleCompleteTranslation('BSB');
        await api.getSimpleCompleteTranslation('BSB');

        expect(fetchMock).toHaveBeenCalledTimes(2);
        expect(fetchMock).toHaveBeenNthCalledWith(
            1,
            'https://bible.helloao.org/api/BSB/complete.simple.json'
        );
    });

    it('gets the simplified version of a translation chapter by following its link', async () => {
        const simplePayload = { chapter: { number: 1 } };
        fetchMock.mockResolvedValue(jsonResponse(simplePayload));

        const api = new FreeUseBibleApi();
        const chapter = {
            simpleChapterApiLink:
                'https://bible.helloao.org/api/BSB/GEN/1.simple.json',
        } as ApiTranslationBookChapter;

        const simple = await api.getSimpleChapter(chapter);

        expect(simple).toEqual(simplePayload);
        expect(fetchMock).toHaveBeenCalledWith(
            'https://bible.helloao.org/api/BSB/GEN/1.simple.json'
        );
    });

    it('gets the simplified version of a commentary chapter by following its link', async () => {
        const simplePayload = { chapter: { number: 1 } };
        fetchMock.mockResolvedValue(jsonResponse(simplePayload));

        const api = new FreeUseBibleApi();
        const chapter = {
            simpleChapterApiLink:
                'https://bible.helloao.org/api/c/matthew_henry/GEN/1.simple.json',
        } as ApiCommentaryBookChapter;

        const simple = await api.getSimpleChapter(chapter);

        expect(simple).toEqual(simplePayload);
        expect(fetchMock).toHaveBeenCalledWith(
            'https://bible.helloao.org/api/c/matthew_henry/GEN/1.simple.json'
        );
    });

    it('returns null for the simplified chapter when the link is missing', async () => {
        const api = new FreeUseBibleApi();
        const chapter = {} as ApiTranslationBookChapter;

        await expect(api.getSimpleChapter(chapter)).resolves.toBeNull();
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('gets the words for a simplified chapter by following its words link', async () => {
        const payload = { verses: {} };
        fetchMock.mockResolvedValue(jsonResponse(payload));

        const api = new FreeUseBibleApi();
        const chapter = {
            thisChapterWordsLink:
                'https://bible.helloao.org/api/engwebp/JHN/1.words.simple.json',
        } as ApiSimpleTranslationBookChapter;

        const words = await api.getSimpleChapterWords(chapter);

        expect(words).toEqual(payload);
        expect(fetchMock).toHaveBeenCalledWith(
            'https://bible.helloao.org/api/engwebp/JHN/1.words.simple.json'
        );
    });

    it('returns null simplified words for chapters that have no annotations', async () => {
        const api = new FreeUseBibleApi();
        const chapter = {} as ApiSimpleTranslationBookChapter;

        await expect(api.getSimpleChapterWords(chapter)).resolves.toBeNull();
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('gets the words for a simplified complete translation chapter by following its words link', async () => {
        const payload = { verses: {} };
        fetchMock.mockResolvedValue(jsonResponse(payload));

        const api = new FreeUseBibleApi();
        const chapter = {
            thisChapterWordsLink:
                'https://bible.helloao.org/api/engwebp/JHN/1.words.simple.json',
        } as SimpleTranslationCompleteChapter;

        const words = await api.getSimpleChapterWords(chapter);

        expect(words).toEqual(payload);
        expect(fetchMock).toHaveBeenCalledWith(
            'https://bible.helloao.org/api/engwebp/JHN/1.words.simple.json'
        );
    });

    it('returns null simplified words for complete translation chapters that have no annotations', async () => {
        const api = new FreeUseBibleApi();
        const chapter = {} as SimpleTranslationCompleteChapter;

        await expect(api.getSimpleChapterWords(chapter)).resolves.toBeNull();
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('gets next and previous chapters when given simplified chapters', async () => {
        const nextPayload = { chapter: { number: 2 } };
        const prevPayload = { chapter: { number: 1 } };
        fetchMock
            .mockResolvedValueOnce(jsonResponse(nextPayload))
            .mockResolvedValueOnce(jsonResponse(prevPayload));

        const api = new FreeUseBibleApi();
        const translationChapter = {
            nextChapterApiLink:
                'https://bible.helloao.org/api/BSB/GEN/2.simple.json',
            previousChapterApiLink:
                'https://bible.helloao.org/api/BSB/GEN/1.simple.json',
        } as ApiSimpleTranslationBookChapter;

        const next = await api.getNextChapter(translationChapter);
        const previous = await api.getPreviousChapter(translationChapter);

        expect(next).toEqual(nextPayload);
        expect(previous).toEqual(prevPayload);

        const commentaryChapter = {
            nextChapterApiLink: null,
            previousChapterApiLink: null,
        } as ApiSimpleCommentaryBookChapter;

        await expect(api.getNextChapter(commentaryChapter)).resolves.toBeNull();
        await expect(
            api.getPreviousChapter(commentaryChapter)
        ).resolves.toBeNull();
    });

    const simpleWordsVerse = {
        type: 'verse',
        number: 1,
        text: 'In the beginning was the Word',
        footnotes: [],
    } as SimpleChapterVerse;

    const simpleWordsPayload = {
        translationId: 'engwebp',
        bookId: 'JHN',
        chapterNumber: 1,
        verses: {
            '1': [
                { start: 0, end: 2, strongs: ['G1722'] },
                { start: 7, end: 16, strongs: ['G0746'] },
            ],
        },
    } as unknown as ApiSimpleTranslationBookChapterWords;

    it('getSimpleWordText slices the annotated word out of the verse text', () => {
        const api = new FreeUseBibleApi();

        expect(
            api.getSimpleWordText(simpleWordsVerse, { start: 7, end: 16 })
        ).toBe('beginning');
    });

    it('getSimpleVerseWords pairs each annotation with its text', () => {
        const api = new FreeUseBibleApi();

        expect(
            api.getSimpleVerseWords(simpleWordsVerse, simpleWordsPayload)
        ).toEqual([
            { start: 0, end: 2, strongs: ['G1722'], text: 'In' },
            { start: 7, end: 16, strongs: ['G0746'], text: 'beginning' },
        ]);
    });

    it('getSimpleVerseWords returns an empty list for verses with no annotations', () => {
        const api = new FreeUseBibleApi();
        const verse = {
            type: 'verse',
            number: 2,
            text: 'The same was in the beginning with God.',
            footnotes: [],
        } as SimpleChapterVerse;

        expect(api.getSimpleVerseWords(verse, simpleWordsPayload)).toEqual([]);
    });

    it('getSimpleChapterVerseText includes verse numbers by default', () => {
        const api = new FreeUseBibleApi();
        const chapter = {
            book: getChapterVerseTextBook,
            chapter: {
                number: 1,
                content: [
                    {
                        type: 'verse',
                        number: 1,
                        text: 'In the beginning',
                    },
                    {
                        type: 'verse',
                        number: 2,
                        text: 'And the earth was formless',
                    },
                ],
            },
        } as ApiSimpleTranslationBookChapter;

        const text = api.getSimpleChapterVerseText(chapter);
        expect(text).toBe(
            'Genesis 1\n[1] In the beginning [2] And the earth was formless'
        );
    });

    it('getSimpleChapterVerseText omits verse numbers when requested', () => {
        const api = new FreeUseBibleApi();
        const chapter = {
            book: getChapterVerseTextBook,
            chapter: {
                number: 1,
                content: [
                    {
                        type: 'verse',
                        number: 3,
                        text: 'Then God said',
                    },
                ],
            },
        } as ApiSimpleTranslationBookChapter;

        const text = api.getSimpleChapterVerseText(chapter, {
            omitVerseNumbers: true,
        });
        expect(text).toBe('Genesis 1\nThen God said');
    });

    it('getSimpleChapterVerseText ignores non-verse chapter content', () => {
        const api = new FreeUseBibleApi();
        const chapter = {
            book: getChapterVerseTextBook,
            chapter: {
                number: 1,
                content: [
                    {
                        type: 'heading',
                        text: 'The Creation',
                    },
                    {
                        type: 'line_break',
                    },
                    {
                        type: 'verse',
                        number: 1,
                        text: 'In the beginning',
                    },
                ],
            },
        } as ApiSimpleTranslationBookChapter;

        const text = api.getSimpleChapterVerseText(chapter);
        expect(text).toBe('Genesis 1\n[1] In the beginning');
    });

    it('getSimpleChapterVerseText renders line_break objects', () => {
        const api = new FreeUseBibleApi();
        const chapter = {
            book: getChapterVerseTextBook,
            chapter: {
                number: 1,
                content: [
                    {
                        type: 'verse',
                        number: 1,
                        text: 'First line',
                    },
                    {
                        type: 'line_break',
                    },
                    {
                        type: 'verse',
                        number: 2,
                        text: 'Second line',
                    },
                ],
            },
        } as ApiSimpleTranslationBookChapter;

        const text = api.getSimpleChapterVerseText(chapter);
        expect(text).toBe('Genesis 1\n[1] First line\n[2] Second line');
    });

    it('getSimpleChapterVerseText omits reference when requested', () => {
        const api = new FreeUseBibleApi();
        const chapter = {
            book: getChapterVerseTextBook,
            chapter: {
                number: 1,
                content: [
                    {
                        type: 'verse',
                        number: 1,
                        text: 'First line',
                    },
                    {
                        type: 'line_break',
                    },
                    {
                        type: 'verse',
                        number: 2,
                        text: 'Second line',
                    },
                ],
            },
        } as ApiSimpleTranslationBookChapter;

        const text = api.getSimpleChapterVerseText(chapter, {
            omitReference: true,
        });
        expect(text).toBe('[1] First line\n[2] Second line');
    });

    it('getSimpleChapterVerseText omits both reference and verse numbers when requested', () => {
        const api = new FreeUseBibleApi();
        const chapter = {
            book: getChapterVerseTextBook,
            chapter: {
                number: 1,
                content: [
                    {
                        type: 'verse',
                        number: 1,
                        text: 'First line',
                    },
                    {
                        type: 'line_break',
                    },
                    {
                        type: 'verse',
                        number: 2,
                        text: 'Second line',
                    },
                ],
            },
        } as ApiSimpleTranslationBookChapter;

        const text = api.getSimpleChapterVerseText(chapter, {
            omitReference: true,
            omitVerseNumbers: true,
        });
        expect(text).toBe('First line\nSecond line');
    });
});

describe('FreeUseBibleApi request cancellation', () => {
    interface PendingFetch {
        url: string;
        signal: AbortSignal | undefined;
        respond: (data: unknown) => void;
    }
    let pending: PendingFetch[];

    beforeEach(() => {
        pending = [];
        // Like a real fetch: stays pending until answered, and rejects with an
        // AbortError when its signal aborts.
        global.fetch = jest.fn(
            (url: string, init?: { signal?: AbortSignal }) =>
                new Promise((resolve, reject) => {
                    const signal = init?.signal;
                    signal?.addEventListener('abort', () => {
                        const error = new Error('aborted');
                        error.name = 'AbortError';
                        reject(error);
                    });
                    pending.push({
                        url,
                        signal,
                        respond: (data) =>
                            resolve({
                                status: 200,
                                statusText: 'OK',
                                json: async () => data,
                            }),
                    });
                })
        ) as unknown as typeof fetch;
    });

    afterEach(() => {
        jest.resetAllMocks();
    });

    const BOOKS_URL = 'https://bible.helloao.org/api/BSB/books.json';

    /**
     * Marks a promise the test awaits later as handled, so if a regression
     * rejects it early, the test fails on its assertion instead of Node
     * crashing on an unhandled rejection.
     */
    function awaitedLater<T>(promise: Promise<T>): Promise<T> {
        promise.catch(() => {});
        return promise;
    }

    it('cancels the download when its only caller aborts', async () => {
        const api = new FreeUseBibleApi();
        const controller = new AbortController();

        const request = api.getTranslationBooks('BSB', undefined, {
            signal: controller.signal,
        });
        controller.abort();

        await expect(request).rejects.toMatchObject({ name: 'AbortError' });
        expect(pending).toHaveLength(1);
        expect(pending[0]!.signal?.aborted).toBe(true);

        // The cancelled download is not cached, so asking again downloads anew.
        const retry = api.getTranslationBooks('BSB');
        expect(pending).toHaveLength(2);
        pending[1]!.respond({ books: ['GEN'] });
        await expect(retry).resolves.toEqual({ books: ['GEN'] });
    });

    it('keeps downloading while another caller is still waiting', async () => {
        const api = new FreeUseBibleApi();
        const first = new AbortController();
        const second = new AbortController();

        const firstRequest = api.getTranslationBooks('BSB', undefined, {
            signal: first.signal,
        });
        const secondRequest = awaitedLater(
            api.getTranslationBooks('BSB', undefined, {
                signal: second.signal,
            })
        );
        first.abort();

        await expect(firstRequest).rejects.toMatchObject({
            name: 'AbortError',
        });
        expect(pending).toHaveLength(1);
        expect(pending[0]!.signal?.aborted).toBe(false);

        pending[0]!.respond({ books: ['GEN'] });
        await expect(secondRequest).resolves.toEqual({ books: ['GEN'] });
    });

    it('never cancels a download that a caller without a signal is waiting on', async () => {
        const api = new FreeUseBibleApi();
        const controller = new AbortController();

        const unsignalled = awaitedLater(api.getTranslationBooks('BSB'));
        const signalled = api.getTranslationBooks('BSB', undefined, {
            signal: controller.signal,
        });
        controller.abort();

        await expect(signalled).rejects.toMatchObject({ name: 'AbortError' });
        expect(global.fetch).toHaveBeenCalledWith(BOOKS_URL);

        pending[0]!.respond({ books: ['GEN'] });
        await expect(unsignalled).resolves.toEqual({ books: ['GEN'] });
    });

    it('cancels a shared download once every caller has aborted', async () => {
        const api = new FreeUseBibleApi();
        const first = new AbortController();
        const second = new AbortController();

        const requests = [
            api.getTranslationBooks('BSB', undefined, { signal: first.signal }),
            api.getTranslationBooks('BSB', undefined, {
                signal: second.signal,
            }),
        ];
        first.abort();
        second.abort();

        for (const request of requests) {
            await expect(request).rejects.toMatchObject({ name: 'AbortError' });
        }
        expect(pending[0]!.signal?.aborted).toBe(true);
    });

    it('starts a fresh download for a caller arriving right after a cancellation', async () => {
        const api = new FreeUseBibleApi();
        const controller = new AbortController();

        const cancelled = api.getTranslationBooks('BSB', undefined, {
            signal: controller.signal,
        });
        controller.abort();
        // Synchronously after the abort, before its rejection has landed.
        const next = awaitedLater(api.getTranslationBooks('BSB'));

        await expect(cancelled).rejects.toMatchObject({ name: 'AbortError' });
        expect(pending).toHaveLength(2);
        pending[1]!.respond({ books: ['GEN'] });
        await expect(next).resolves.toEqual({ books: ['GEN'] });
    });

    it('rejects an already-aborted signal without downloading', async () => {
        const api = new FreeUseBibleApi();
        const controller = new AbortController();
        controller.abort();

        await expect(
            api.getTranslationBooks('BSB', undefined, {
                signal: controller.signal,
            })
        ).rejects.toMatchObject({ name: 'AbortError' });
        expect(pending).toHaveLength(0);
    });

    it('ignores an abort after the response has arrived', async () => {
        const api = new FreeUseBibleApi();
        const controller = new AbortController();

        const request = api.getTranslationBooks('BSB', undefined, {
            signal: controller.signal,
        });
        pending[0]!.respond({ books: ['GEN'] });
        await expect(request).resolves.toEqual({ books: ['GEN'] });
        controller.abort();

        // Still cached: no new download.
        await expect(api.getTranslationBooks('BSB')).resolves.toEqual({
            books: ['GEN'],
        });
        expect(pending).toHaveLength(1);
    });

    it("passes the caller's signal straight through for uncached requests", async () => {
        const api = new FreeUseBibleApi();
        const controller = new AbortController();

        const request = api.getCompleteTranslation('BSB', undefined, {
            signal: controller.signal,
        });
        controller.abort();

        await expect(request).rejects.toMatchObject({ name: 'AbortError' });
        expect(pending[0]!.signal).toBe(controller.signal);
    });

    it('accepts a signal on link-following methods', async () => {
        const api = new FreeUseBibleApi();
        const controller = new AbortController();
        const chapter = {
            nextChapterApiLink: '/api/BSB/GEN/2.json',
        } as ApiTranslationBookChapter;

        const request = api.getNextChapter(chapter, undefined, {
            signal: controller.signal,
        });
        controller.abort();

        await expect(request).rejects.toMatchObject({ name: 'AbortError' });
        expect(pending[0]!.url).toBe(
            'https://bible.helloao.org/api/BSB/GEN/2.json'
        );
    });
});

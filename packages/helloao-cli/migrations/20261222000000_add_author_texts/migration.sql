
-- CreateTable
CREATE TABLE "Author" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "website" TEXT,
    "description" TEXT,
    "imageUrl" TEXT,
    "sha256" TEXT
);

-- CreateTable
CREATE TABLE "AuthorText" (
    "id" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "language" TEXT NOT NULL,
    "additionalLanguagesJson" TEXT NOT NULL,
    "textDirection" TEXT NOT NULL,
    "date" TEXT,
    "locationJson" TEXT,
    "translationOfAuthorId" TEXT,
    "translationOfTextId" TEXT,
    "licenseUrl" TEXT NOT NULL,
    "licenseNotes" TEXT,
    "licenseNotice" TEXT,
    "licenseJson" TEXT,
    "order" INTEGER NOT NULL,
    "sha256" TEXT,

    PRIMARY KEY ("authorId", "id"),
    CONSTRAINT "AuthorText_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "Author" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "AuthorTextPart" (
    "number" INTEGER NOT NULL,
    "authorId" TEXT NOT NULL,
    "textId" TEXT NOT NULL,
    "title" TEXT,
    "date" TEXT,
    "locationJson" TEXT,
    "contentJson" TEXT,
    "sha256" TEXT,

    PRIMARY KEY ("authorId", "textId", "number"),
    CONSTRAINT "AuthorTextPart_authorId_textId_fkey" FOREIGN KEY ("authorId", "textId") REFERENCES "AuthorText" ("authorId", "id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "AuthorTextPartCredit" (
    "authorId" TEXT NOT NULL,
    "textId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "order" INTEGER NOT NULL,
    "creditedAuthorId" TEXT NOT NULL,
    "role" TEXT,

    PRIMARY KEY ("authorId", "textId", "number", "order"),
    CONSTRAINT "AuthorTextPartCredit_authorId_textId_number_fkey" FOREIGN KEY ("authorId", "textId", "number") REFERENCES "AuthorTextPart" ("authorId", "textId", "number") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "AuthorTextPartAudioUrl" (
    "authorId" TEXT NOT NULL,
    "textId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "audio" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "metadataJson" TEXT,

    PRIMARY KEY ("authorId", "textId", "number", "audio"),
    CONSTRAINT "AuthorTextPartAudioUrl_authorId_textId_number_fkey" FOREIGN KEY ("authorId", "textId", "number") REFERENCES "AuthorTextPart" ("authorId", "textId", "number") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "AuthorTextPartAudioTiming" (
    "authorId" TEXT NOT NULL,
    "textId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "audio" TEXT NOT NULL,
    "wordsJson" TEXT NOT NULL,

    PRIMARY KEY ("authorId", "textId", "number", "audio"),
    CONSTRAINT "AuthorTextPartAudioTiming_authorId_textId_number_fkey" FOREIGN KEY ("authorId", "textId", "number") REFERENCES "AuthorTextPart" ("authorId", "textId", "number") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "AuthorText_translationOfAuthorId_translationOfTextId_idx" ON "AuthorText"("translationOfAuthorId", "translationOfTextId");

-- CreateIndex
CREATE INDEX "AuthorTextPartCredit_creditedAuthorId_idx" ON "AuthorTextPartCredit"("creditedAuthorId");


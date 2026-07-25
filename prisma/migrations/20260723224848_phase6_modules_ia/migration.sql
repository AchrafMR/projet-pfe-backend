-- CreateEnum
CREATE TYPE "StatutIA" AS ENUM ('en_attente', 'terminee', 'echouee');

-- CreateTable
CREATE TABLE "revues_code" (
    "id" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "declenchePar" TEXT NOT NULL,
    "modeleUtilise" TEXT,
    "statut" "StatutIA" NOT NULL DEFAULT 'en_attente',
    "scoreQualite" DOUBLE PRECISION,
    "problemesSecurite" JSONB,
    "feedbackBonnesPratiques" TEXT,
    "messageErreur" TEXT,
    "reponseBruteIA" JSONB,
    "dateCreation" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "revues_code_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "analyses_rapport" (
    "id" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "declenchePar" TEXT NOT NULL,
    "modeleUtilise" TEXT,
    "statut" "StatutIA" NOT NULL DEFAULT 'en_attente',
    "sectionsManquantes" JSONB,
    "scoreClarte" DOUBLE PRECISION,
    "scoreGlobal" DOUBLE PRECISION,
    "resumeIA" TEXT,
    "messageErreur" TEXT,
    "dateCreation" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "analyses_rapport_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "revues_code_documentId_dateCreation_idx" ON "revues_code"("documentId", "dateCreation");

-- CreateIndex
CREATE INDEX "analyses_rapport_documentId_dateCreation_idx" ON "analyses_rapport"("documentId", "dateCreation");

-- AddForeignKey
ALTER TABLE "revues_code" ADD CONSTRAINT "revues_code_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "documents"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "revues_code" ADD CONSTRAINT "revues_code_declenchePar_fkey" FOREIGN KEY ("declenchePar") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "analyses_rapport" ADD CONSTRAINT "analyses_rapport_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "documents"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "analyses_rapport" ADD CONSTRAINT "analyses_rapport_declenchePar_fkey" FOREIGN KEY ("declenchePar") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- CreateEnum
CREATE TYPE "Role" AS ENUM ('etudiant', 'encadrant', 'administration');

-- CreateTable
CREATE TABLE "users" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "motDePasse" TEXT NOT NULL,
    "nomComplet" TEXT NOT NULL,
    "role" "Role" NOT NULL,
    "photoProfilUrl" TEXT,
    "estActif" BOOLEAN NOT NULL DEFAULT true,
    "doitChangerMotDePasse" BOOLEAN NOT NULL DEFAULT true,
    "tentativesEchouees" INTEGER NOT NULL DEFAULT 0,
    "verrouilleJusqua" TIMESTAMP(3),
    "dateCreation" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "dateMiseAJour" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tokens_rafraichissement" (
    "id" TEXT NOT NULL,
    "utilisateurId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "dateExpiration" TIMESTAMP(3) NOT NULL,
    "dateRevocation" TIMESTAMP(3),
    "dateCreation" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tokens_rafraichissement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tokens_reinitialisation" (
    "id" TEXT NOT NULL,
    "utilisateurId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "dateExpiration" TIMESTAMP(3) NOT NULL,
    "dateUtilisation" TIMESTAMP(3),
    "dateCreation" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tokens_reinitialisation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "tokens_rafraichissement_tokenHash_key" ON "tokens_rafraichissement"("tokenHash");

-- CreateIndex
CREATE INDEX "tokens_rafraichissement_utilisateurId_idx" ON "tokens_rafraichissement"("utilisateurId");

-- CreateIndex
CREATE UNIQUE INDEX "tokens_reinitialisation_tokenHash_key" ON "tokens_reinitialisation"("tokenHash");

-- CreateIndex
CREATE INDEX "tokens_reinitialisation_utilisateurId_idx" ON "tokens_reinitialisation"("utilisateurId");

-- AddForeignKey
ALTER TABLE "tokens_rafraichissement" ADD CONSTRAINT "tokens_rafraichissement_utilisateurId_fkey" FOREIGN KEY ("utilisateurId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tokens_reinitialisation" ADD CONSTRAINT "tokens_reinitialisation_utilisateurId_fkey" FOREIGN KEY ("utilisateurId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

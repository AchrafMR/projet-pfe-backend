-- CreateEnum
CREATE TYPE "TypeNotification" AS ENUM ('changement_statut', 'nouveau_message', 'revue_ia_prete', 'echeance', 'note_validee', 'reunion_planifiee', 'reunion_rappel', 'compte_cree');

-- CreateTable
CREATE TABLE "messages" (
    "id" TEXT NOT NULL,
    "projetId" TEXT NOT NULL,
    "expediteurId" TEXT NOT NULL,
    "destinataireId" TEXT NOT NULL,
    "contenu" TEXT NOT NULL,
    "estLu" BOOLEAN NOT NULL DEFAULT false,
    "dateEnvoi" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" TEXT NOT NULL,
    "utilisateurId" TEXT NOT NULL,
    "type" "TypeNotification" NOT NULL,
    "contenu" TEXT NOT NULL,
    "lienCible" TEXT,
    "estLue" BOOLEAN NOT NULL DEFAULT false,
    "dateCreation" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "messages_projetId_dateEnvoi_idx" ON "messages"("projetId", "dateEnvoi");

-- CreateIndex
CREATE INDEX "messages_destinataireId_estLu_idx" ON "messages"("destinataireId", "estLu");

-- CreateIndex
CREATE INDEX "notifications_utilisateurId_estLue_idx" ON "notifications"("utilisateurId", "estLue");

-- CreateIndex
CREATE INDEX "notifications_utilisateurId_dateCreation_idx" ON "notifications"("utilisateurId", "dateCreation");

-- AddForeignKey
ALTER TABLE "messages" ADD CONSTRAINT "messages_projetId_fkey" FOREIGN KEY ("projetId") REFERENCES "projets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "messages" ADD CONSTRAINT "messages_expediteurId_fkey" FOREIGN KEY ("expediteurId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "messages" ADD CONSTRAINT "messages_destinataireId_fkey" FOREIGN KEY ("destinataireId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_utilisateurId_fkey" FOREIGN KEY ("utilisateurId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

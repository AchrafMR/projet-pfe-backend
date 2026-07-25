-- CreateEnum
CREATE TYPE "TypeDocument" AS ENUM ('rapport', 'code', 'presentation');

-- CreateTable
CREATE TABLE "documents" (
    "id" TEXT NOT NULL,
    "projetId" TEXT NOT NULL,
    "type" "TypeDocument" NOT NULL,
    "urlFichier" TEXT,
    "urlRepoGit" TEXT,
    "nomFichier" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "estCourante" BOOLEAN NOT NULL DEFAULT true,
    "tailleFichier" INTEGER,
    "dateDepot" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "documents_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "documents_projetId_type_estCourante_idx" ON "documents"("projetId", "type", "estCourante");

-- CreateIndex
CREATE UNIQUE INDEX "documents_projetId_type_version_key" ON "documents"("projetId", "type", "version");

-- AddForeignKey
ALTER TABLE "documents" ADD CONSTRAINT "documents_projetId_fkey" FOREIGN KEY ("projetId") REFERENCES "projets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- CheckConstraint
-- Pour `code` : exactement un des deux champs (urlFichier XOR urlRepoGit).
-- Pour `rapport`/`presentation` : urlRepoGit doit être null (urlFichier requis,
-- vérifié en zod/service — non exprimable ici sans bloquer un dépôt en cours).
ALTER TABLE "documents" ADD CONSTRAINT "documents_code_xor_check" CHECK (
  (
    "type" = 'code'
    AND (("urlFichier" IS NOT NULL) <> ("urlRepoGit" IS NOT NULL))
  )
  OR (
    "type" <> 'code'
    AND "urlRepoGit" IS NULL
  )
);

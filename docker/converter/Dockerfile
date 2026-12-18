# The converter: LibreOffice (Writer, no GUI) turns a DOCX into a PDF, and
# poppler-utils reads the PDF back (pdfinfo, pdffonts, pdftotext).
# Carlito has the same metrics as Calibri, so the PDF lays out the way Word does.
#
# src/export/converter.ts runs it with no network, a read-only root, every
# capability dropped, and only a fresh temp folder mounted at /work.
# The base image is pinned by digest (debian:trixie-slim).
FROM debian:trixie-slim@sha256:8aa5a7bf5a1955bddbe7d74fcdd0b91ab30e74362a8b73af672b0481b35b44a0

# Build time only: apt installs without asking questions.
ARG DEBIAN_FRONTEND=noninteractive

RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      libreoffice-writer-nogui \
      poppler-utils \
      fonts-crosextra-carlito \
      fonts-liberation \
 && rm -rf /var/lib/apt/lists/* \
 && fc-cache -f \
 && useradd --uid 10001 --user-group --no-create-home --home-dir /tmp --shell /usr/sbin/nologin converter

# HOME is the in-memory /tmp at run time: LibreOffice and fontconfig write their
# profile and cache there, since the root filesystem is read-only.
ENV HOME=/tmp \
    LANG=C.UTF-8

USER 10001:10001
WORKDIR /work

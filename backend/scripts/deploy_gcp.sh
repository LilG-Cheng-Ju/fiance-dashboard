#!/usr/bin/env bash
set -euo pipefail

# Manual fallback image build via Cloud Build to Artifact Registry.
# Primary deployment path is Cloud Run native continuous deployment on v* tags
# (see docs/DEPLOY.md).

REGION="${REGION:-asia-east1}"
PROJECT_ID="${PROJECT_ID:-finance-dashboard-487816}"
REPO="${REPO:-finance-backend}"
IMAGE="${IMAGE:-finance-backend}"
TAG="${TAG:-latest}"

IMAGE_URI="${REGION}-docker.pkg.dev/${PROJECT_ID}/${REPO}/${IMAGE}:${TAG}"

gcloud builds submit --tag "${IMAGE_URI}"

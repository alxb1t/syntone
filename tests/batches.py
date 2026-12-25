"""Batches of short tracks for tests."""

from syntone.session import Asked, Batch

GLASS = Asked("Glass grid", "soft steady kick", "Electronic", "Steady", tempo=120, length=10)
LANTERN = Asked("Lantern hours", "slow strings", "Cinematic", "Calm", tempo=100, length=10)
BATCH = Batch(limit=0.25, highest_price=0.30, tracks=(GLASS, GLASS, LANTERN))

# 0120 — Hip flexors and neck are muscles of the app

**Date:** 2027-01-02 · **Status:** proposed (branch claude/hip-flexors-neck) · Adds to ADR 0067

## Problem
The 3D body, and with it the muscle list, was exported without the iliopsoas and the neck. A hanging leg raise gave its hip work to the quads and adductors, two hip flexor stretches named no hip flexor, and the 8 neck exercises of our source had been left out of the catalogue, since no muscle could be named for them.

## Decision
- **Two new groups.** *Hip flexors*: psoas major and iliacus. *Neck*: sternocleidomastoid, scalenes, deep neck flexors (longus capitis and colli), splenius, deep neck extensors (semispinalis cervicis, longissimus capitis and cervicis).
- **Nothing else moves.** Rectus femoris and sartorius stay under Quads, pectineus under Adductors, tensor fasciae latae under Abductors, upper traps and levator scapulae under Traps: that is where a lifter looks for them, and past figures keep their meaning. On the radar hip flexors count to Hips and the neck to Back.
- **The shapes come from the same Z-Anatomy file the body was made from**, and line up with it to a millimetre (`scripts/z-anatomy/add-muscles.py`, `muscles-added.bin`). Same licence, same credit.
- **Seen and tapped without a special case.** The iliopsoas reaches the surface at the top of the thigh, inside the sartorius, and a tap there meets it first. Chosen, from there or from the list, it is lit and everything else is seen through, as for every muscle.
- **Shares were judged exercise by exercise** for all 868 by a large language model reading each movement: 104 changed. The work was taken first from the muscles that had stood in for the new ones. The 8 neck exercises are back (876).
- **Muscle figures of past workouts follow.** They are worked out from the exercise as it is now and stored nowhere, so an old leg raise shows its hip flexors too. Sets, volume and records don't change. An exercise of your own keeps the muscles you gave it.
- **An app from before is asked to update** (`SYNC_PROTOCOL` 5, ADR 0085): it can neither draw nor name the new muscles, and its summaries would fail on them.

## Left as it is
The suggestion of an opposite muscle pairs hip flexors with glutes; the neck has no pair.

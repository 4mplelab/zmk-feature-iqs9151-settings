/*
 * SPDX-License-Identifier: MIT
 *
 * The finger's touch signal of each split half, for the touch sensitivity
 * page. Each half with an IQS9151 samples its own driver while asked to; a
 * peripheral sends its numbers to the central over the split relay
 * (CONFIG_ZMK_SPLIT_RELAY_EVENT on both halves).
 */

#pragma once

#include <stdbool.h>
#include <stdint.h>

/* Halves the central keeps numbers for: itself (source 0) and peripherals 1..N. */
#define IQS9151_TOUCH_SIGNAL_SOURCES 5

/*
 * A touch that peaks within this share of the reach from any side counts as
 * "at the edge".
 */
#define IQS9151_TOUCH_SIGNAL_EDGE_PERCENT 15

struct iqs9151_touch_signal_record {
    /* Whether this half has reported at all. */
    bool known;
    bool touching;
    /* Largest rise of a channel over its reference, per mille. */
    uint16_t peak_permille;
    /* Highest peak of the touches in the middle, lowest peak at the edges; 0: none yet. */
    uint16_t center_max_permille;
    uint16_t edge_min_permille;
    /* enum iqs9151_touch_ati_state of the last runtime ATI, and its compensation. */
    uint8_t ati_state;
    uint16_t compensation_max;
    /* What the device runs now. */
    uint8_t applied_touch;
    uint16_t applied_ati;
    /* Changes on every new number, so a reader can tell stale data apart. */
    uint16_t seq;
};

/*
 * Central: keeps every half sampling for a few more seconds (reset also clears
 * their middle/edge records) and returns the latest numbers of `source`.
 * Returns -EINVAL for a source out of range.
 */
int iqs9151_touch_signal_poll(uint8_t source, bool reset,
                              struct iqs9151_touch_signal_record *record, uint32_t *age_ms);

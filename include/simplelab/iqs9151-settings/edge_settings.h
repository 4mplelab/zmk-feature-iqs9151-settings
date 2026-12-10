/*
 * SPDX-License-Identifier: MIT
 *
 * Edge gesture settings, all in IQS9151_SETTINGS_SUBSYSTEM_ID:
 *
 * On each half with an IQS9151 (<e> is l, r, t or b):
 *   edge_<e>_on     bool   slides along the edge start gestures
 *   edge_<e>_swipe  bool   moving inward from the edge is a swipe (act_<s><e>_swipe);
 *                   the cursor never starts from a swipe edge
 *   edge_<e>_width  1..50  percent of the pad, inward from the edge
 *   edge_<e>_from   0..99  start of the range along the edge, percent
 *   edge_<e>_to     1..100 end of the range along the edge, percent
 *   edge_start_lr   1..4095 slide along the left/right edge (Y units) before a
 *                   gesture starts; also the move in Y that leaves a top/bottom edge
 *   edge_start_tb   1..4095 slide along the top/bottom edge (X units) before a
 *                   gesture starts; also the move in X that leaves a left/right edge
 *   edge_swipe_dist 1..4095 inward movement that makes a swipe, every edge
 *   pad_rx, pad_tx  the pad's electrode columns and rows (read-only)
 *
 * On the central with zmk,input-processor-iqs9151-edge (<s> is the source,
 * <e> is l, r, t, b, or c for drawing circles and p for a pinch, which act
 * like a slide along a side edge: clockwise and closing are down):
 *   act_<s><e>  bytes, one action, little-endian:
 *     [0]     1 (format version)
 *     [1]     IQS9151_EDGE_ACTION_*
 *     [2..3]  1..1000 movement per scroll or step
 *     [4]     bit 0 swaps the directions, bit 1 keeps scrolls going after the
 *             finger lifts (inertia)
 *     then 10-byte bindings (behavior id u16, param1 u32, param2 u32): sliding
 *     up or right, sliding down or left, and for l, r, t, b a swipe inward
 *     from the edge. 25 bytes for c and p, 35 for the edges; any other value
 *     keeps the devicetree action.
 *   act_inertia_decay  900..995 how fast every edge's scroll inertia slows down:
 *                      speed x value/1000 every 10 ms (higher glides longer)
 * A behavior with id 0 keeps the edge's devicetree default binding; a binding
 * whose parameters do not suit its behavior does too. A behavior
 * with id IQS9151_SETTINGS_COMBO_BEHAVIOR_ID runs the output behavior of the
 * runtime combo whose index is param1 (zmk-feature-runtime-combo); the edge
 * does nothing while that combo is empty or disabled. The combo's layers and
 * timing do not apply to edges.
 */

#pragma once

/* Not a ZMK behavior local id: those count up from 1. */
#define IQS9151_SETTINGS_COMBO_BEHAVIOR_ID 0xFFFF

/* Pushes the stored edge settings to the driver and the edge processor. */
int iqs9151_settings_edges_apply(void);

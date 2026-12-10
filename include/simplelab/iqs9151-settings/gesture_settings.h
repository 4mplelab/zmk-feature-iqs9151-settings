/*
 * SPDX-License-Identifier: MIT
 */

#pragma once

#include <stdbool.h>
#include <stdint.h>

/* Custom settings subsystem that owns every key below. */
#define IQS9151_SETTINGS_SUBSYSTEM_ID "simplelab__iqs9151_settings"

#define IQS9151_SETTINGS_KEY_1F_TAP "1f_tap"
#define IQS9151_SETTINGS_KEY_1F_TAP_MS "1f_tap_ms"
#define IQS9151_SETTINGS_KEY_1F_TAP_MOVE "1f_tap_move"
#define IQS9151_SETTINGS_KEY_1F_TAPDRAG "1f_tapdrag"
#define IQS9151_SETTINGS_KEY_1F_TAPDRAG_MS "1f_tapdrag_ms"
#define IQS9151_SETTINGS_KEY_2F_TAP "2f_tap"
#define IQS9151_SETTINGS_KEY_2F_TAP_MS "2f_tap_ms"
#define IQS9151_SETTINGS_KEY_2F_TAP_MOVE "2f_tap_move"
#define IQS9151_SETTINGS_KEY_1F_INERTIA "1f_inertia"
#define IQS9151_SETTINGS_KEY_1F_INERTIA_DECAY "1f_inertia_decay"
#define IQS9151_SETTINGS_KEY_2F_SCROLL "2f_scroll"
#define IQS9151_SETTINGS_KEY_2F_INERTIA "2f_inertia"
#define IQS9151_SETTINGS_KEY_2F_INERTIA_DECAY "2f_inertia_decay"
#define IQS9151_SETTINGS_KEY_1F_LIFT_MS "1f_lift_ms"
#define IQS9151_SETTINGS_KEY_1F_POINTER "1f_pointer"
#define IQS9151_SETTINGS_KEY_1F_SPEED_NARROW "1f_speed_narrow"
#define IQS9151_SETTINGS_KEY_1F_CIRCLE "1f_circle"
#define IQS9151_SETTINGS_KEY_1F_CIRCLE_DEG "1f_circle_deg"
#define IQS9151_SETTINGS_KEY_1F_CIRCLE_ROUND "1f_circle_round"
#define IQS9151_SETTINGS_KEY_1F_CIRCLE_MS "1f_circle_ms"
#define IQS9151_SETTINGS_KEY_2F_PINCH "2f_pinch"
#define IQS9151_SETTINGS_KEY_2F_PINCH_START "2f_pinch_start"

/* Matches the driver's IQS9151_GESTURE_VALUE_MIN/MAX. */
#define IQS9151_SETTINGS_GESTURE_VALUE_MIN 1
#define IQS9151_SETTINGS_GESTURE_VALUE_MAX 1000

/*
 * Inertia decay: speed x value/1000 every 10 ms (higher glides longer). The
 * same range as the edge scroll inertia; within the driver's
 * IQS9151_GESTURE_DECAY_MIN/MAX.
 */
#define IQS9151_SETTINGS_DECAY_MIN 900
#define IQS9151_SETTINGS_DECAY_MAX 995

/* Matches the driver's IQS9151_GESTURE_LIFT_DELAY_MAX; 0 turns it off. */
#define IQS9151_SETTINGS_LIFT_MS_MAX 60

/* Matches the driver's IQS9151_GESTURE_NARROW_PERCENT_MIN/MAX. */
#define IQS9151_SETTINGS_SPEED_NARROW_MIN 50
#define IQS9151_SETTINGS_SPEED_NARROW_MAX 300

/* Matches the driver's IQS9151_GESTURE_CIRCLE_START_MIN/MAX. */
#define IQS9151_SETTINGS_CIRCLE_DEG_MIN 90
#define IQS9151_SETTINGS_CIRCLE_DEG_MAX 1080

/* Matches the driver's IQS9151_GESTURE_CIRCLE_ROUNDNESS_MAX; 0 turns it off. */
#define IQS9151_SETTINGS_CIRCLE_ROUND_MAX 100

/* Matches the driver's IQS9151_GESTURE_CIRCLE_MAX_MS_MAX; 0 is no limit. */
#define IQS9151_SETTINGS_CIRCLE_MS_MAX 3000

/* 2f_pinch: the driver's IQS9151_PINCH_MODE_OFF, _WHEEL and _ACTION. */
#define IQS9151_SETTINGS_PINCH_OFF 0
#define IQS9151_SETTINGS_PINCH_WHEEL 1
#define IQS9151_SETTINGS_PINCH_ACTION 2
/* Matches the driver's IQS9151_GESTURE_PINCH_START_MIN/MAX. */
#define IQS9151_SETTINGS_PINCH_START_MIN 1
#define IQS9151_SETTINGS_PINCH_START_MAX 2000

struct iqs9151_settings_gesture {
    bool one_finger_tap;
    uint16_t one_finger_tap_ms;
    uint16_t one_finger_tap_move;
    bool one_finger_tapdrag;
    uint16_t one_finger_tapdrag_ms;
    bool two_finger_tap;
    uint16_t two_finger_tap_ms;
    uint16_t two_finger_tap_move;
    /* The cursor keeps going after a one-finger flick. */
    bool one_finger_inertia;
    uint16_t one_finger_inertia_decay;
    /* Two fingers scroll, and the scroll keeps going after they lift. */
    bool two_finger_scroll;
    bool two_finger_inertia;
    uint16_t two_finger_inertia_decay;
    /* One-finger movement is sent this late; the rest is dropped on lift. */
    uint16_t one_finger_lift_ms;
    /* One finger moves the cursor; off leaves only edges, taps and 2F. */
    bool one_finger_pointer;
    /* Cursor speed across the pad's narrow side relative to along it, percent. */
    uint16_t one_finger_speed_narrow;
    /*
     * Drawing circles runs the circle action (act_<s>c) once the path has
     * turned one_finger_circle_deg in one direction along a path with a
     * roundness (4 pi area / length^2) of at least one_finger_circle_round
     * percent, within one_finger_circle_ms (0 is no limit). Needs the
     * driver's CONFIG_INPUT_IQS9151_CIRCLE_SCROLL.
     */
    bool one_finger_circle;
    uint16_t one_finger_circle_deg;
    uint8_t one_finger_circle_round;
    uint16_t one_finger_circle_ms;
    /* IQS9151_SETTINGS_PINCH_*; ACTION runs the pinch action (act_<s>p). */
    uint8_t two_finger_pinch;
    /* Change in the fingers' distance that starts a pinch. */
    uint16_t two_finger_pinch_start;
};

void iqs9151_settings_gesture_read(struct iqs9151_settings_gesture *gesture);
/* Pushes the stored values to every IQS9151 on this half. */
int iqs9151_settings_gesture_apply(void);

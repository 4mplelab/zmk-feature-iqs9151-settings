/*
 * SPDX-License-Identifier: MIT
 */

#pragma once

#include <stdint.h>

/*
 * Touch sensitivity of every IQS9151 on this half, in the
 * IQS9151_SETTINGS_SUBSYSTEM_ID subsystem.
 *
 * tp_touch: the Touch Set Threshold Multiplier. A channel counts as touched
 * when its count rises above reference x (1 + value / 128); smaller is more
 * sensitive. The clear threshold follows it at the driver's default ratio
 * (CONFIG_INPUT_IQS9151_TOUCH_CLEAR_THRESHOLD / _SET_THRESHOLD).
 *
 * tp_ati: the Trackpad ATI Target. Higher makes the signal itself larger; a
 * change runs the trackpad ATI again (about 0.3 s without input). A stored
 * value other than the driver's default runs that ATI at every boot.
 */
#define IQS9151_SETTINGS_KEY_TP_TOUCH "tp_touch"
#define IQS9151_SETTINGS_KEY_TP_ATI "tp_ati"

/* The driver's IQS9151_TOUCH_THRESHOLD_MIN/MAX and IQS9151_TOUCH_ATI_TARGET_MIN/MAX. */
#define IQS9151_SETTINGS_TP_TOUCH_MIN 1
#define IQS9151_SETTINGS_TP_TOUCH_MAX 255
#define IQS9151_SETTINGS_TP_ATI_MIN 100
#define IQS9151_SETTINGS_TP_ATI_MAX 1000

/* Clear threshold for a set threshold, at the driver's default ratio. */
uint8_t iqs9151_settings_touch_clear_for(uint8_t touch_set);
/* Pushes the stored values to every IQS9151 on this half. */
int iqs9151_settings_touch_apply(void);

/*
 * SPDX-License-Identifier: MIT
 *
 * Runtime one- and two-finger gesture settings for every IQS9151 on this half.
 * Values are stored with zmk-feature-custom-settings, so a split central can
 * read and write the peripheral's values over the custom settings relay.
 */

#include <zephyr/devicetree.h>
#include <zephyr/logging/log.h>

#include <string.h>

#include <zmk/event_manager.h>
#include <cormoran/zmk/custom_settings.h>
#include <simplelab/iqs9151-settings/gesture_settings.h>

#if DT_HAS_COMPAT_STATUS_OKAY(azoteq_iqs9151)
#include <zmk/iqs9151_gesture.h>
#endif

LOG_MODULE_DECLARE(zmk, CONFIG_ZMK_LOG_LEVEL);

/* Defaults follow the driver Kconfig; the fallbacks keep hardware-free builds working. */
#ifdef CONFIG_INPUT_IQS9151
#define DEFAULT_1F_TAP IS_ENABLED(CONFIG_INPUT_IQS9151_1F_TAP_ENABLE)
#define DEFAULT_1F_TAP_MS CONFIG_INPUT_IQS9151_1F_TAP_MAX_MS
#define DEFAULT_1F_TAP_MOVE CONFIG_INPUT_IQS9151_1F_TAP_MOVE
#define DEFAULT_1F_TAPDRAG IS_ENABLED(CONFIG_INPUT_IQS9151_1F_PRESSHOLD_ENABLE)
#define DEFAULT_1F_TAPDRAG_MS CONFIG_INPUT_IQS9151_1F_TAPDRAG_GAP_MAX_MS
#define DEFAULT_2F_TAP IS_ENABLED(CONFIG_INPUT_IQS9151_2F_TAP_ENABLE)
#define DEFAULT_2F_TAP_MS CONFIG_INPUT_IQS9151_2F_TAP_MAX_MS
#define DEFAULT_2F_TAP_MOVE CONFIG_INPUT_IQS9151_2F_TAP_MOVE
#define DEFAULT_1F_INERTIA IS_ENABLED(CONFIG_INPUT_IQS9151_CURSOR_INERTIA_ENABLE)
#define DEFAULT_1F_INERTIA_DECAY CONFIG_INPUT_IQS9151_CURSOR_INERTIA_DECAY
#define DEFAULT_2F_SCROLL                                                                          \
    (IS_ENABLED(CONFIG_INPUT_IQS9151_SCROLL_X_ENABLE) ||                                           \
     IS_ENABLED(CONFIG_INPUT_IQS9151_SCROLL_Y_ENABLE))
#define DEFAULT_2F_INERTIA IS_ENABLED(CONFIG_INPUT_IQS9151_SCROLL_INERTIA_ENABLE)
#define DEFAULT_2F_INERTIA_DECAY CONFIG_INPUT_IQS9151_SCROLL_INERTIA_DECAY
#define DEFAULT_1F_LIFT_MS CONFIG_INPUT_IQS9151_LIFT_DELAY_MS
#define DEFAULT_1F_SPEED_NARROW CONFIG_INPUT_IQS9151_CURSOR_NARROW_PERCENT
#define DEFAULT_2F_PINCH                                                                           \
    (IS_ENABLED(CONFIG_INPUT_IQS9151_2F_PINCH_ACTION)   ? IQS9151_SETTINGS_PINCH_ACTION            \
     : IS_ENABLED(CONFIG_INPUT_IQS9151_2F_PINCH_ENABLE) ? IQS9151_SETTINGS_PINCH_WHEEL             \
                                                        : IQS9151_SETTINGS_PINCH_OFF)
#define DEFAULT_2F_PINCH_START CONFIG_INPUT_IQS9151_2F_PINCH_START_DISTANCE
#else
#define DEFAULT_1F_TAP true
#define DEFAULT_1F_TAP_MS 250
#define DEFAULT_1F_TAP_MOVE 50
#define DEFAULT_1F_TAPDRAG true
#define DEFAULT_1F_TAPDRAG_MS 160
#define DEFAULT_2F_TAP true
#define DEFAULT_2F_TAP_MS 250
#define DEFAULT_2F_TAP_MOVE 50
#define DEFAULT_1F_INERTIA true
#define DEFAULT_1F_INERTIA_DECAY 950
#define DEFAULT_2F_SCROLL true
#define DEFAULT_2F_INERTIA true
#define DEFAULT_2F_INERTIA_DECAY 980
#define DEFAULT_1F_LIFT_MS 33
#define DEFAULT_1F_SPEED_NARROW 100
#define DEFAULT_2F_PINCH IQS9151_SETTINGS_PINCH_WHEEL
#define DEFAULT_2F_PINCH_START 100
#endif

#ifdef CONFIG_INPUT_IQS9151_CIRCLE_SCROLL
#define DEFAULT_1F_CIRCLE true
#define DEFAULT_1F_CIRCLE_DEG CONFIG_INPUT_IQS9151_CIRCLE_START_DEG
#define DEFAULT_1F_CIRCLE_ROUND CONFIG_INPUT_IQS9151_CIRCLE_ROUNDNESS
#define DEFAULT_1F_CIRCLE_MS CONFIG_INPUT_IQS9151_CIRCLE_MAX_MS
#else
#define DEFAULT_1F_CIRCLE false
#define DEFAULT_1F_CIRCLE_DEG 300
#define DEFAULT_1F_CIRCLE_ROUND 40
#define DEFAULT_1F_CIRCLE_MS 1000
#endif

#define CLAMP_DECAY(_value) CLAMP(_value, IQS9151_SETTINGS_DECAY_MIN, IQS9151_SETTINGS_DECAY_MAX)

#define GESTURE_BOOL(_name, _key, _default)                                                        \
    ZMK_CUSTOM_SETTING_DEFINE(                                                                     \
        _name, IQS9151_SETTINGS_SUBSYSTEM_ID, _key, ZMK_CUSTOM_SETTING_VALUE_TYPE_BOOL,            \
        ZMK_CUSTOM_SETTING_VALUE_BOOL(_default), ZMK_CUSTOM_SETTING_CONFIDENTIALITY_RPC_PUBLIC,    \
        ZMK_CUSTOM_SETTING_PERMISSION_UNSECURE, ZMK_CUSTOM_SETTING_PERMISSION_UNSECURE,            \
        ZMK_CUSTOM_SETTING_NO_CONSTRAINT)

#define GESTURE_RANGE(_name, _key, _default, _min, _max)                                           \
    ZMK_CUSTOM_SETTING_DEFINE(                                                                     \
        _name, IQS9151_SETTINGS_SUBSYSTEM_ID, _key, ZMK_CUSTOM_SETTING_VALUE_TYPE_INT32,           \
        ZMK_CUSTOM_SETTING_VALUE_INT32(_default), ZMK_CUSTOM_SETTING_CONFIDENTIALITY_RPC_PUBLIC,   \
        ZMK_CUSTOM_SETTING_PERMISSION_UNSECURE, ZMK_CUSTOM_SETTING_PERMISSION_UNSECURE,            \
        ZMK_CUSTOM_SETTING_RANGE_INT32(_min, _max))

#define GESTURE_INT(_name, _key, _default)                                                         \
    ZMK_CUSTOM_SETTING_DEFINE(                                                                     \
        _name, IQS9151_SETTINGS_SUBSYSTEM_ID, _key, ZMK_CUSTOM_SETTING_VALUE_TYPE_INT32,           \
        ZMK_CUSTOM_SETTING_VALUE_INT32(_default), ZMK_CUSTOM_SETTING_CONFIDENTIALITY_RPC_PUBLIC,   \
        ZMK_CUSTOM_SETTING_PERMISSION_UNSECURE, ZMK_CUSTOM_SETTING_PERMISSION_UNSECURE,            \
        ZMK_CUSTOM_SETTING_RANGE_INT32(IQS9151_SETTINGS_GESTURE_VALUE_MIN,                         \
                                       IQS9151_SETTINGS_GESTURE_VALUE_MAX))

GESTURE_BOOL(iqs9151_1f_tap, IQS9151_SETTINGS_KEY_1F_TAP, DEFAULT_1F_TAP);
GESTURE_INT(iqs9151_1f_tap_ms, IQS9151_SETTINGS_KEY_1F_TAP_MS, DEFAULT_1F_TAP_MS);
GESTURE_INT(iqs9151_1f_tap_move, IQS9151_SETTINGS_KEY_1F_TAP_MOVE, DEFAULT_1F_TAP_MOVE);
GESTURE_BOOL(iqs9151_1f_tapdrag, IQS9151_SETTINGS_KEY_1F_TAPDRAG, DEFAULT_1F_TAPDRAG);
GESTURE_INT(iqs9151_1f_tapdrag_ms, IQS9151_SETTINGS_KEY_1F_TAPDRAG_MS, DEFAULT_1F_TAPDRAG_MS);
GESTURE_BOOL(iqs9151_2f_tap, IQS9151_SETTINGS_KEY_2F_TAP, DEFAULT_2F_TAP);
GESTURE_INT(iqs9151_2f_tap_ms, IQS9151_SETTINGS_KEY_2F_TAP_MS, DEFAULT_2F_TAP_MS);
GESTURE_INT(iqs9151_2f_tap_move, IQS9151_SETTINGS_KEY_2F_TAP_MOVE, DEFAULT_2F_TAP_MOVE);

#define GESTURE_DECAY(_name, _key, _default)                                                       \
    ZMK_CUSTOM_SETTING_DEFINE(                                                                     \
        _name, IQS9151_SETTINGS_SUBSYSTEM_ID, _key, ZMK_CUSTOM_SETTING_VALUE_TYPE_INT32,           \
        ZMK_CUSTOM_SETTING_VALUE_INT32(CLAMP_DECAY(_default)),                                     \
        ZMK_CUSTOM_SETTING_CONFIDENTIALITY_RPC_PUBLIC, ZMK_CUSTOM_SETTING_PERMISSION_UNSECURE,     \
        ZMK_CUSTOM_SETTING_PERMISSION_UNSECURE,                                                    \
        ZMK_CUSTOM_SETTING_RANGE_INT32(IQS9151_SETTINGS_DECAY_MIN, IQS9151_SETTINGS_DECAY_MAX))

ZMK_CUSTOM_SETTING_DEFINE(iqs9151_1f_lift_ms, IQS9151_SETTINGS_SUBSYSTEM_ID,
                          IQS9151_SETTINGS_KEY_1F_LIFT_MS, ZMK_CUSTOM_SETTING_VALUE_TYPE_INT32,
                          ZMK_CUSTOM_SETTING_VALUE_INT32(DEFAULT_1F_LIFT_MS),
                          ZMK_CUSTOM_SETTING_CONFIDENTIALITY_RPC_PUBLIC,
                          ZMK_CUSTOM_SETTING_PERMISSION_UNSECURE,
                          ZMK_CUSTOM_SETTING_PERMISSION_UNSECURE,
                          ZMK_CUSTOM_SETTING_RANGE_INT32(0, IQS9151_SETTINGS_LIFT_MS_MAX));

GESTURE_BOOL(iqs9151_1f_pointer, IQS9151_SETTINGS_KEY_1F_POINTER, true);
ZMK_CUSTOM_SETTING_DEFINE(iqs9151_1f_speed_narrow, IQS9151_SETTINGS_SUBSYSTEM_ID,
                          IQS9151_SETTINGS_KEY_1F_SPEED_NARROW, ZMK_CUSTOM_SETTING_VALUE_TYPE_INT32,
                          ZMK_CUSTOM_SETTING_VALUE_INT32(DEFAULT_1F_SPEED_NARROW),
                          ZMK_CUSTOM_SETTING_CONFIDENTIALITY_RPC_PUBLIC,
                          ZMK_CUSTOM_SETTING_PERMISSION_UNSECURE,
                          ZMK_CUSTOM_SETTING_PERMISSION_UNSECURE,
                          ZMK_CUSTOM_SETTING_RANGE_INT32(IQS9151_SETTINGS_SPEED_NARROW_MIN,
                                                         IQS9151_SETTINGS_SPEED_NARROW_MAX));
GESTURE_BOOL(iqs9151_1f_inertia, IQS9151_SETTINGS_KEY_1F_INERTIA, DEFAULT_1F_INERTIA);
GESTURE_DECAY(iqs9151_1f_inertia_decay, IQS9151_SETTINGS_KEY_1F_INERTIA_DECAY,
              DEFAULT_1F_INERTIA_DECAY);
GESTURE_BOOL(iqs9151_2f_scroll, IQS9151_SETTINGS_KEY_2F_SCROLL, DEFAULT_2F_SCROLL);
GESTURE_BOOL(iqs9151_2f_inertia, IQS9151_SETTINGS_KEY_2F_INERTIA, DEFAULT_2F_INERTIA);
GESTURE_DECAY(iqs9151_2f_inertia_decay, IQS9151_SETTINGS_KEY_2F_INERTIA_DECAY,
              DEFAULT_2F_INERTIA_DECAY);
GESTURE_BOOL(iqs9151_1f_circle, IQS9151_SETTINGS_KEY_1F_CIRCLE, DEFAULT_1F_CIRCLE);
GESTURE_RANGE(iqs9151_1f_circle_deg, IQS9151_SETTINGS_KEY_1F_CIRCLE_DEG, DEFAULT_1F_CIRCLE_DEG,
              IQS9151_SETTINGS_CIRCLE_DEG_MIN, IQS9151_SETTINGS_CIRCLE_DEG_MAX);
GESTURE_RANGE(iqs9151_1f_circle_round, IQS9151_SETTINGS_KEY_1F_CIRCLE_ROUND,
              DEFAULT_1F_CIRCLE_ROUND, 0, IQS9151_SETTINGS_CIRCLE_ROUND_MAX);
GESTURE_RANGE(iqs9151_1f_circle_ms, IQS9151_SETTINGS_KEY_1F_CIRCLE_MS, DEFAULT_1F_CIRCLE_MS, 0,
              IQS9151_SETTINGS_CIRCLE_MS_MAX);
GESTURE_RANGE(iqs9151_2f_pinch, IQS9151_SETTINGS_KEY_2F_PINCH, DEFAULT_2F_PINCH,
              IQS9151_SETTINGS_PINCH_OFF, IQS9151_SETTINGS_PINCH_ACTION);
GESTURE_RANGE(iqs9151_2f_pinch_start, IQS9151_SETTINGS_KEY_2F_PINCH_START, DEFAULT_2F_PINCH_START,
              IQS9151_SETTINGS_PINCH_START_MIN, IQS9151_SETTINGS_PINCH_START_MAX);

static bool read_bool(const struct zmk_custom_setting *setting) {
    struct zmk_custom_setting_value value;

    return zmk_custom_setting_read(setting, &value) == 0 && value.bool_value;
}

static uint16_t read_u16(const struct zmk_custom_setting *setting, uint16_t fallback) {
    struct zmk_custom_setting_value value;

    if (zmk_custom_setting_read(setting, &value) != 0) {
        return fallback;
    }
    return (uint16_t)CLAMP(value.int32_value, IQS9151_SETTINGS_GESTURE_VALUE_MIN,
                           IQS9151_SETTINGS_GESTURE_VALUE_MAX);
}

static uint16_t read_lift_ms(void) {
    struct zmk_custom_setting_value value;

    if (zmk_custom_setting_read(&iqs9151_1f_lift_ms, &value) != 0) {
        return DEFAULT_1F_LIFT_MS;
    }
    return (uint16_t)CLAMP(value.int32_value, 0, IQS9151_SETTINGS_LIFT_MS_MAX);
}

static uint16_t read_speed_narrow(void) {
    struct zmk_custom_setting_value value;

    if (zmk_custom_setting_read(&iqs9151_1f_speed_narrow, &value) != 0) {
        return DEFAULT_1F_SPEED_NARROW;
    }
    return (uint16_t)CLAMP(value.int32_value, IQS9151_SETTINGS_SPEED_NARROW_MIN,
                           IQS9151_SETTINGS_SPEED_NARROW_MAX);
}

static int32_t read_range(const struct zmk_custom_setting *setting, int32_t fallback, int32_t min,
                          int32_t max) {
    struct zmk_custom_setting_value value;

    if (zmk_custom_setting_read(setting, &value) != 0) {
        return fallback;
    }
    return CLAMP(value.int32_value, min, max);
}

static uint16_t read_decay(const struct zmk_custom_setting *setting, uint16_t fallback) {
    struct zmk_custom_setting_value value;

    if (zmk_custom_setting_read(setting, &value) != 0) {
        return CLAMP_DECAY(fallback);
    }
    return (uint16_t)CLAMP_DECAY(value.int32_value);
}

void iqs9151_settings_gesture_read(struct iqs9151_settings_gesture *gesture) {
    *gesture = (struct iqs9151_settings_gesture){
        .one_finger_tap = read_bool(&iqs9151_1f_tap),
        .one_finger_tap_ms = read_u16(&iqs9151_1f_tap_ms, DEFAULT_1F_TAP_MS),
        .one_finger_tap_move = read_u16(&iqs9151_1f_tap_move, DEFAULT_1F_TAP_MOVE),
        .one_finger_tapdrag = read_bool(&iqs9151_1f_tapdrag),
        .one_finger_tapdrag_ms = read_u16(&iqs9151_1f_tapdrag_ms, DEFAULT_1F_TAPDRAG_MS),
        .two_finger_tap = read_bool(&iqs9151_2f_tap),
        .two_finger_tap_ms = read_u16(&iqs9151_2f_tap_ms, DEFAULT_2F_TAP_MS),
        .two_finger_tap_move = read_u16(&iqs9151_2f_tap_move, DEFAULT_2F_TAP_MOVE),
        .one_finger_inertia = read_bool(&iqs9151_1f_inertia),
        .one_finger_inertia_decay = read_decay(&iqs9151_1f_inertia_decay, DEFAULT_1F_INERTIA_DECAY),
        .two_finger_scroll = read_bool(&iqs9151_2f_scroll),
        .two_finger_inertia = read_bool(&iqs9151_2f_inertia),
        .two_finger_inertia_decay = read_decay(&iqs9151_2f_inertia_decay, DEFAULT_2F_INERTIA_DECAY),
        .one_finger_lift_ms = read_lift_ms(),
        .one_finger_pointer = read_bool(&iqs9151_1f_pointer),
        .one_finger_speed_narrow = read_speed_narrow(),
        .one_finger_circle = read_bool(&iqs9151_1f_circle),
        .one_finger_circle_deg =
            read_range(&iqs9151_1f_circle_deg, DEFAULT_1F_CIRCLE_DEG,
                       IQS9151_SETTINGS_CIRCLE_DEG_MIN, IQS9151_SETTINGS_CIRCLE_DEG_MAX),
        .one_finger_circle_round = read_range(&iqs9151_1f_circle_round, DEFAULT_1F_CIRCLE_ROUND, 0,
                                              IQS9151_SETTINGS_CIRCLE_ROUND_MAX),
        .one_finger_circle_ms = read_range(&iqs9151_1f_circle_ms, DEFAULT_1F_CIRCLE_MS, 0,
                                           IQS9151_SETTINGS_CIRCLE_MS_MAX),
        .two_finger_pinch = read_range(&iqs9151_2f_pinch, DEFAULT_2F_PINCH,
                                       IQS9151_SETTINGS_PINCH_OFF, IQS9151_SETTINGS_PINCH_ACTION),
        .two_finger_pinch_start =
            read_range(&iqs9151_2f_pinch_start, DEFAULT_2F_PINCH_START,
                       IQS9151_SETTINGS_PINCH_START_MIN, IQS9151_SETTINGS_PINCH_START_MAX),
    };
}

#if DT_HAS_COMPAT_STATUS_OKAY(azoteq_iqs9151)

/*
 * The driver's tap-drag flags press the button even when the tap flag is off,
 * so a disabled tap clears both. Two-finger tap-drag is not a user setting and
 * keeps its Kconfig default while the tap is on.
 */
static void to_driver_config(const struct iqs9151_settings_gesture *gesture,
                             struct iqs9151_gesture_config *config) {
    iqs9151_gesture_config_default(config);
    config->one_finger_tap_enable = gesture->one_finger_tap;
    config->one_finger_tap_max_ms = gesture->one_finger_tap_ms;
    config->one_finger_tap_move = gesture->one_finger_tap_move;
    config->one_finger_tapdrag_enable = gesture->one_finger_tap && gesture->one_finger_tapdrag;
    config->one_finger_tapdrag_gap_ms = gesture->one_finger_tapdrag_ms;
    config->two_finger_tap_enable = gesture->two_finger_tap;
    config->two_finger_tap_max_ms = gesture->two_finger_tap_ms;
    config->two_finger_tap_move = gesture->two_finger_tap_move;
    config->two_finger_tapdrag_enable =
        gesture->two_finger_tap && config->two_finger_tapdrag_enable;
    config->cursor_inertia_enable = gesture->one_finger_inertia;
    config->cursor_inertia_decay = gesture->one_finger_inertia_decay;
    config->two_finger_scroll_enable = gesture->two_finger_scroll;
    config->scroll_inertia_enable = gesture->two_finger_scroll && gesture->two_finger_inertia;
    config->scroll_inertia_decay = gesture->two_finger_inertia_decay;
    config->lift_delay_ms = gesture->one_finger_lift_ms;
    config->pointer_enable = gesture->one_finger_pointer;
    config->cursor_narrow_percent = gesture->one_finger_speed_narrow;
    config->circle_enable = gesture->one_finger_circle;
    config->circle_start_deg = gesture->one_finger_circle_deg;
    config->circle_roundness = gesture->one_finger_circle_round;
    config->circle_max_ms = gesture->one_finger_circle_ms;
    config->pinch_mode = gesture->two_finger_pinch;
    config->pinch_start = gesture->two_finger_pinch_start;
}

#define IQS9151_DEVICE_AND_COMMA(node_id) DEVICE_DT_GET(node_id),

static const struct device *const iqs9151_devices[] = {
    DT_FOREACH_STATUS_OKAY(azoteq_iqs9151, IQS9151_DEVICE_AND_COMMA)};

static void apply_to_devices(const struct iqs9151_settings_gesture *gesture) {
    struct iqs9151_gesture_config config;

    to_driver_config(gesture, &config);
    for (size_t i = 0; i < ARRAY_SIZE(iqs9151_devices); i++) {
        if (!device_is_ready(iqs9151_devices[i])) {
            continue;
        }
        int ret = iqs9151_gesture_config_set(iqs9151_devices[i], &config);
        if (ret < 0) {
            LOG_WRN("Failed to apply IQS9151 gesture settings (%d)", ret);
        }
    }
}

#else

static void apply_to_devices(const struct iqs9151_settings_gesture *gesture) {
    ARG_UNUSED(gesture);
}

#endif

int iqs9151_settings_gesture_apply(void) {
    struct iqs9151_settings_gesture gesture;

    iqs9151_settings_gesture_read(&gesture);
    LOG_DBG("1f pointer=%d narrow=%u%% tap=%d %ums %u, tapdrag=%d %ums, inertia=%d %u, lift=%ums; "
            "2f tap=%d "
            "%ums %u, scroll=%d, inertia=%d %u; circle=%d %u %u%% %ums; pinch=%u %u",
            gesture.one_finger_pointer, gesture.one_finger_speed_narrow, gesture.one_finger_tap,
            gesture.one_finger_tap_ms, gesture.one_finger_tap_move, gesture.one_finger_tapdrag,
            gesture.one_finger_tapdrag_ms, gesture.one_finger_inertia,
            gesture.one_finger_inertia_decay, gesture.one_finger_lift_ms, gesture.two_finger_tap,
            gesture.two_finger_tap_ms, gesture.two_finger_tap_move, gesture.two_finger_scroll,
            gesture.two_finger_inertia, gesture.two_finger_inertia_decay, gesture.one_finger_circle,
            gesture.one_finger_circle_deg, gesture.one_finger_circle_round,
            gesture.one_finger_circle_ms, gesture.two_finger_pinch, gesture.two_finger_pinch_start);
    apply_to_devices(&gesture);
    return 0;
}

static int gesture_settings_listener(const zmk_event_t *eh) {
    const struct zmk_custom_setting_changed *changed = as_zmk_custom_setting_changed(eh);

    if (changed != NULL &&
        strcmp(changed->setting->custom_subsystem_id, IQS9151_SETTINGS_SUBSYSTEM_ID) != 0) {
        return ZMK_EV_EVENT_BUBBLE;
    }

    iqs9151_settings_gesture_apply();
    return ZMK_EV_EVENT_BUBBLE;
}

ZMK_LISTENER(iqs9151_gesture_settings, gesture_settings_listener);
ZMK_SUBSCRIPTION(iqs9151_gesture_settings, zmk_custom_settings_initialized);
ZMK_SUBSCRIPTION(iqs9151_gesture_settings, zmk_custom_setting_changed);

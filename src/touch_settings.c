/*
 * SPDX-License-Identifier: MIT
 *
 * Runtime touch sensitivity for every IQS9151 on this half. Values are stored
 * with zmk-feature-custom-settings, so a split central can read and write the
 * peripheral's values over the custom settings relay.
 */

#include <zephyr/devicetree.h>
#include <zephyr/logging/log.h>

#include <string.h>

#include <zmk/event_manager.h>
#include <cormoran/zmk/custom_settings.h>
#include <simplelab/iqs9151-settings/gesture_settings.h>
#include <simplelab/iqs9151-settings/touch_settings.h>

#if DT_HAS_COMPAT_STATUS_OKAY(azoteq_iqs9151)
#include <zmk/iqs9151_touch.h>
#endif

LOG_MODULE_DECLARE(zmk, CONFIG_ZMK_LOG_LEVEL);

/* Defaults follow the driver Kconfig; the fallbacks keep hardware-free builds working. */
#ifdef CONFIG_INPUT_IQS9151
#define DEFAULT_TP_TOUCH CONFIG_INPUT_IQS9151_TOUCH_SET_THRESHOLD
#define DEFAULT_TP_CLEAR CONFIG_INPUT_IQS9151_TOUCH_CLEAR_THRESHOLD
#define DEFAULT_TP_ATI CONFIG_INPUT_IQS9151_ATI_TARGETCOUNT
#else
#define DEFAULT_TP_TOUCH 30
#define DEFAULT_TP_CLEAR 26
#define DEFAULT_TP_ATI 400
#endif

#define TOUCH_RANGE(_name, _key, _default, _min, _max)                                             \
    ZMK_CUSTOM_SETTING_DEFINE(                                                                     \
        _name, IQS9151_SETTINGS_SUBSYSTEM_ID, _key, ZMK_CUSTOM_SETTING_VALUE_TYPE_INT32,           \
        ZMK_CUSTOM_SETTING_VALUE_INT32(CLAMP(_default, _min, _max)),                               \
        ZMK_CUSTOM_SETTING_CONFIDENTIALITY_RPC_PUBLIC, ZMK_CUSTOM_SETTING_PERMISSION_UNSECURE,     \
        ZMK_CUSTOM_SETTING_PERMISSION_UNSECURE, ZMK_CUSTOM_SETTING_RANGE_INT32(_min, _max))

TOUCH_RANGE(iqs9151_tp_touch, IQS9151_SETTINGS_KEY_TP_TOUCH, DEFAULT_TP_TOUCH,
            IQS9151_SETTINGS_TP_TOUCH_MIN, IQS9151_SETTINGS_TP_TOUCH_MAX);
TOUCH_RANGE(iqs9151_tp_ati, IQS9151_SETTINGS_KEY_TP_ATI, DEFAULT_TP_ATI,
            IQS9151_SETTINGS_TP_ATI_MIN, IQS9151_SETTINGS_TP_ATI_MAX);

static int32_t read_range(const struct zmk_custom_setting *setting, int32_t fallback, int32_t min,
                          int32_t max) {
    struct zmk_custom_setting_value value;

    if (zmk_custom_setting_read(setting, &value) != 0) {
        return CLAMP(fallback, min, max);
    }
    return CLAMP(value.int32_value, min, max);
}

uint8_t iqs9151_settings_touch_clear_for(uint8_t touch_set) {
    BUILD_ASSERT(DEFAULT_TP_TOUCH > 0, "Touch set threshold default must be positive");
    if (touch_set == DEFAULT_TP_TOUCH) {
        return MIN(DEFAULT_TP_CLEAR, touch_set);
    }
    const uint32_t clear =
        ((uint32_t)touch_set * DEFAULT_TP_CLEAR + DEFAULT_TP_TOUCH / 2) / DEFAULT_TP_TOUCH;
    return (uint8_t)CLAMP(clear, IQS9151_SETTINGS_TP_TOUCH_MIN, touch_set);
}

#if DT_HAS_COMPAT_STATUS_OKAY(azoteq_iqs9151)

#define IQS9151_DEVICE_AND_COMMA(node_id) DEVICE_DT_GET(node_id),

static const struct device *const iqs9151_devices[] = {
    DT_FOREACH_STATUS_OKAY(azoteq_iqs9151, IQS9151_DEVICE_AND_COMMA)};

static void apply_to_devices(const struct iqs9151_touch_config *config) {
    for (size_t i = 0; i < ARRAY_SIZE(iqs9151_devices); i++) {
        if (!device_is_ready(iqs9151_devices[i])) {
            continue;
        }
        int ret = iqs9151_touch_config_set(iqs9151_devices[i], config);
        if (ret < 0) {
            LOG_WRN("Failed to apply IQS9151 touch settings (%d)", ret);
        }
    }
}

#else

struct iqs9151_touch_config {
    uint8_t touch_set;
    uint8_t touch_clear;
    uint16_t ati_target;
};

static void apply_to_devices(const struct iqs9151_touch_config *config) { ARG_UNUSED(config); }

#endif

int iqs9151_settings_touch_apply(void) {
    const uint8_t touch_set =
        (uint8_t)read_range(&iqs9151_tp_touch, DEFAULT_TP_TOUCH, IQS9151_SETTINGS_TP_TOUCH_MIN,
                            IQS9151_SETTINGS_TP_TOUCH_MAX);
    const struct iqs9151_touch_config config = {
        .touch_set = touch_set,
        .touch_clear = iqs9151_settings_touch_clear_for(touch_set),
        .ati_target =
            (uint16_t)read_range(&iqs9151_tp_ati, DEFAULT_TP_ATI, IQS9151_SETTINGS_TP_ATI_MIN,
                                 IQS9151_SETTINGS_TP_ATI_MAX),
    };

    LOG_DBG("touch set=%u clear=%u ati=%u", config.touch_set, config.touch_clear,
            config.ati_target);
    apply_to_devices(&config);
    return 0;
}

static int touch_settings_listener(const zmk_event_t *eh) {
    const struct zmk_custom_setting_changed *changed = as_zmk_custom_setting_changed(eh);

    if (changed != NULL &&
        (strcmp(changed->setting->custom_subsystem_id, IQS9151_SETTINGS_SUBSYSTEM_ID) != 0 ||
         (changed->setting != &iqs9151_tp_touch && changed->setting != &iqs9151_tp_ati))) {
        return ZMK_EV_EVENT_BUBBLE;
    }

    iqs9151_settings_touch_apply();
    return ZMK_EV_EVENT_BUBBLE;
}

ZMK_LISTENER(iqs9151_touch_settings, touch_settings_listener);
ZMK_SUBSCRIPTION(iqs9151_touch_settings, zmk_custom_settings_initialized);
ZMK_SUBSCRIPTION(iqs9151_touch_settings, zmk_custom_setting_changed);

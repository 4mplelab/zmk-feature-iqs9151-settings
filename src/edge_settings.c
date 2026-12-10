/*
 * SPDX-License-Identifier: MIT
 *
 * Edge gesture settings.
 *
 * - On every half with an IQS9151: each edge's on/off, swipe on/off, width,
 *   and range along the edge, the slide distance before a gesture starts, the
 *   swipe distance, and the pad's Rx/Tx counts (read-only, for drawing the
 *   pad). Applied with iqs9151_edge_config_set().
 * - On the central with zmk,input-processor-iqs9151-edge: what each edge, the
 *   circle and the pinch of each split source do, and each edge's swipe.
 *   Applied with iqs9151_edge_action_set().
 */

#include <zephyr/devicetree.h>
#include <zephyr/init.h>
#include <zephyr/logging/log.h>
#include <zephyr/sys/util.h>

#include <string.h>

#include <zephyr/sys/byteorder.h>

#include <zmk/event_manager.h>
#include <cormoran/zmk/custom_settings.h>
#include <simplelab/iqs9151-settings/edge_settings.h>
#include <simplelab/iqs9151-settings/gesture_settings.h>

LOG_MODULE_DECLARE(zmk, CONFIG_ZMK_LOG_LEVEL);

#define SETTING(_name, _key, _type, _default, _write, _constraint)                                 \
    ZMK_CUSTOM_SETTING_DEFINE(_name, IQS9151_SETTINGS_SUBSYSTEM_ID, _key, _type, _default,         \
                              ZMK_CUSTOM_SETTING_CONFIDENTIALITY_RPC_PUBLIC,                       \
                              ZMK_CUSTOM_SETTING_PERMISSION_UNSECURE, _write, _constraint)

#define BOOL_SETTING(_name, _key, _default)                                                        \
    SETTING(_name, _key, ZMK_CUSTOM_SETTING_VALUE_TYPE_BOOL,                                       \
            ZMK_CUSTOM_SETTING_VALUE_BOOL(_default), ZMK_CUSTOM_SETTING_PERMISSION_UNSECURE,       \
            ZMK_CUSTOM_SETTING_NO_CONSTRAINT)

#define INT_SETTING(_name, _key, _default, _min, _max)                                             \
    SETTING(_name, _key, ZMK_CUSTOM_SETTING_VALUE_TYPE_INT32,                                      \
            ZMK_CUSTOM_SETTING_VALUE_INT32(_default), ZMK_CUSTOM_SETTING_PERMISSION_UNSECURE,      \
            ZMK_CUSTOM_SETTING_RANGE_INT32(_min, _max))

static int32_t read_int(const struct zmk_custom_setting *setting, int32_t fallback) {
    struct zmk_custom_setting_value value;

    return zmk_custom_setting_read(setting, &value) == 0 ? value.int32_value : fallback;
}

static bool read_bool(const struct zmk_custom_setting *setting) {
    struct zmk_custom_setting_value value;

    return zmk_custom_setting_read(setting, &value) == 0 && value.bool_value;
}

/* ------------------------------------------------------------------------ */
/* Edge zones on this half                                                   */
/* ------------------------------------------------------------------------ */

#if IS_ENABLED(CONFIG_INPUT_IQS9151_EDGE_GESTURES) && DT_HAS_COMPAT_STATUS_OKAY(azoteq_iqs9151)

#include <zmk/iqs9151_edge_config.h>

/* Parameters must not share a name with a pasted suffix such as _swipe. */
#define ZONE_SETTINGS(_e, _letter, _enabled, _swipe_on, _default_width)                            \
    BOOL_SETTING(edge_##_letter##_on, "edge_" #_letter "_on", _enabled);                           \
    BOOL_SETTING(edge_##_letter##_swipe, "edge_" #_letter "_swipe", _swipe_on);                    \
    INT_SETTING(edge_##_letter##_width, "edge_" #_letter "_width", _default_width,                 \
                IQS9151_EDGE_WIDTH_MIN, IQS9151_EDGE_WIDTH_MAX);                                   \
    INT_SETTING(edge_##_letter##_from, "edge_" #_letter "_from", 0, 0, 99);                        \
    INT_SETTING(edge_##_letter##_to, "edge_" #_letter "_to", 100, 1, 100)

ZONE_SETTINGS(0, l, IS_ENABLED(CONFIG_INPUT_IQS9151_EDGE_LEFT_ENABLE),
              IS_ENABLED(CONFIG_INPUT_IQS9151_EDGE_LEFT_SWIPE),
              CONFIG_INPUT_IQS9151_EDGE_ZONE_PERCENT_SIDES);
ZONE_SETTINGS(1, r, IS_ENABLED(CONFIG_INPUT_IQS9151_EDGE_RIGHT_ENABLE),
              IS_ENABLED(CONFIG_INPUT_IQS9151_EDGE_RIGHT_SWIPE),
              CONFIG_INPUT_IQS9151_EDGE_ZONE_PERCENT_SIDES);
ZONE_SETTINGS(2, t, IS_ENABLED(CONFIG_INPUT_IQS9151_EDGE_TOP_ENABLE),
              IS_ENABLED(CONFIG_INPUT_IQS9151_EDGE_TOP_SWIPE),
              CONFIG_INPUT_IQS9151_EDGE_ZONE_PERCENT_ENDS);
ZONE_SETTINGS(3, b, IS_ENABLED(CONFIG_INPUT_IQS9151_EDGE_BOTTOM_ENABLE),
              IS_ENABLED(CONFIG_INPUT_IQS9151_EDGE_BOTTOM_SWIPE),
              CONFIG_INPUT_IQS9151_EDGE_ZONE_PERCENT_ENDS);
/* Inward movement from a swipe edge that makes a swipe, for every edge. */
INT_SETTING(edge_swipe_dist, "edge_swipe_dist", CONFIG_INPUT_IQS9151_EDGE_SWIPE_DISTANCE,
            IQS9151_EDGE_SWIPE_DISTANCE_MIN, IQS9151_EDGE_SWIPE_DISTANCE_MAX);
/* Left/right edges slide in Y, top/bottom in X; the axes differ per millimetre. */
INT_SETTING(edge_start_lr, "edge_start_lr", CONFIG_INPUT_IQS9151_EDGE_START_MOVE_SIDES,
            IQS9151_EDGE_START_MOVE_MIN, IQS9151_EDGE_START_MOVE_MAX);
INT_SETTING(edge_start_tb, "edge_start_tb", CONFIG_INPUT_IQS9151_EDGE_START_MOVE_ENDS,
            IQS9151_EDGE_START_MOVE_MIN, IQS9151_EDGE_START_MOVE_MAX);

/* Filled in at boot from the driver; writes are ignored. */
SETTING(pad_rx, "pad_rx", ZMK_CUSTOM_SETTING_VALUE_TYPE_INT32, ZMK_CUSTOM_SETTING_VALUE_INT32(0),
        ZMK_CUSTOM_SETTING_PERMISSION_SECURE, ZMK_CUSTOM_SETTING_NO_CONSTRAINT);
SETTING(pad_tx, "pad_tx", ZMK_CUSTOM_SETTING_VALUE_TYPE_INT32, ZMK_CUSTOM_SETTING_VALUE_INT32(0),
        ZMK_CUSTOM_SETTING_PERMISSION_SECURE, ZMK_CUSTOM_SETTING_NO_CONSTRAINT);

static const struct zmk_custom_setting *const zone_settings[IQS9151_EDGE_ZONE_COUNT][5] = {
    {&edge_l_on, &edge_l_width, &edge_l_from, &edge_l_to, &edge_l_swipe},
    {&edge_r_on, &edge_r_width, &edge_r_from, &edge_r_to, &edge_r_swipe},
    {&edge_t_on, &edge_t_width, &edge_t_from, &edge_t_to, &edge_t_swipe},
    {&edge_b_on, &edge_b_width, &edge_b_from, &edge_b_to, &edge_b_swipe},
};

#define IQS9151_DEVICE_AND_COMMA(node_id) DEVICE_DT_GET(node_id),

static const struct device *const iqs9151_devices[] = {
    DT_FOREACH_STATUS_OKAY(azoteq_iqs9151, IQS9151_DEVICE_AND_COMMA)};

static void apply_zones(void) {
    struct iqs9151_edge_config config;

    iqs9151_edge_config_default(&config);
    for (size_t i = 0; i < IQS9151_EDGE_ZONE_COUNT; i++) {
        struct iqs9151_edge_zone *zone = &config.zones[i];

        zone->enabled = read_bool(zone_settings[i][0]);
        zone->swipe = read_bool(zone_settings[i][4]);
        zone->width_percent = (uint8_t)read_int(zone_settings[i][1], zone->width_percent);
        zone->from_percent = (uint8_t)read_int(zone_settings[i][2], 0);
        zone->to_percent = (uint8_t)read_int(zone_settings[i][3], 100);
        if (zone->from_percent >= zone->to_percent) {
            /* An empty range would be rejected; keep the whole edge instead. */
            zone->from_percent = 0U;
            zone->to_percent = 100U;
        }
    }
    config.start_move_sides = (uint16_t)read_int(&edge_start_lr, config.start_move_sides);
    config.start_move_ends = (uint16_t)read_int(&edge_start_tb, config.start_move_ends);
    config.swipe_distance = (uint16_t)read_int(&edge_swipe_dist, config.swipe_distance);

    for (size_t i = 0; i < ARRAY_SIZE(iqs9151_devices); i++) {
        if (!device_is_ready(iqs9151_devices[i])) {
            continue;
        }
        int ret = iqs9151_edge_config_set(iqs9151_devices[i], &config);
        if (ret < 0) {
            LOG_WRN("Failed to apply IQS9151 edge zones (%d)", ret);
        }
    }
}

static struct zmk_custom_setting_value pad_rx_value = {.type = ZMK_CUSTOM_SETTING_VALUE_TYPE_INT32};
static struct zmk_custom_setting_value pad_tx_value = {.type = ZMK_CUSTOM_SETTING_VALUE_TYPE_INT32};

static void install_zone_defaults(void) {
    uint8_t rx = 0U;
    uint8_t tx = 0U;

    /* The pad of the first IQS9151 on this half is the one drawn. */
    if (ARRAY_SIZE(iqs9151_devices) > 0 && device_is_ready(iqs9151_devices[0]) &&
        iqs9151_pad_size_get(iqs9151_devices[0], &rx, &tx) == 0) {
        pad_rx_value.int32_value = rx;
        pad_tx_value.int32_value = tx;
        (void)zmk_custom_setting_set_default(&pad_rx, &pad_rx_value);
        (void)zmk_custom_setting_set_default(&pad_tx, &pad_tx_value);
    }
}

#else

static void apply_zones(void) {}
static void install_zone_defaults(void) {}

#endif

/* ------------------------------------------------------------------------ */
/* Edge actions on the central                                               */
/* ------------------------------------------------------------------------ */

#if IS_ENABLED(CONFIG_ZMK_INPUT_PROCESSOR_IQS9151_EDGE) && IS_ENABLED(CONFIG_ZMK_BEHAVIOR_LOCAL_IDS)

#include <dt-bindings/zmk/iqs9151_edge.h>
#include <drivers/behavior.h>
#include <zmk/behavior.h>
#include <zmk/iqs9151_edge_action.h>

#if IS_ENABLED(CONFIG_ZMK_RUNTIME_COMBO)
#include <cormoran/runtime_combo/runtime_combo.h>
#endif

#define SOURCES CONFIG_ZMK_INPUT_PROCESSOR_IQS9151_EDGE_SOURCES
/* l, r, t, b, then c (circle) and p (pinch): IQS9151_EDGE_ZONE_* order. */
#define EDGES 6
#define SWIPE_EDGES 4

/*
 * One bytes setting per action, "act_<source><edge>", e.g. "act_0r". See
 * edge_settings.h for the layout. Each setting costs flash and RAM, so the
 * fields of an action share one.
 */
#define ACTION_BLOB_VERSION 1
#define ACTION_HEAD_SIZE 5
#define ACTION_BINDING_SIZE 10
#define ACTION_SIZE(_bindings) (ACTION_HEAD_SIZE + (_bindings) * ACTION_BINDING_SIZE)

BUILD_ASSERT(ACTION_SIZE(3) <= CONFIG_ZMK_CUSTOM_SETTINGS_VALUE_MAX_SIZE,
             "An edge action does not fit a custom setting value");

#define ACTION_SETTING(_s, _letter)                                                                \
    SETTING(act_##_s##_letter, "act_" #_s #_letter, ZMK_CUSTOM_SETTING_VALUE_TYPE_BYTES,           \
            ((struct zmk_custom_setting_value){.type = ZMK_CUSTOM_SETTING_VALUE_TYPE_BYTES}),      \
            ZMK_CUSTOM_SETTING_PERMISSION_UNSECURE, ZMK_CUSTOM_SETTING_NO_CONSTRAINT)

#define SOURCE_SETTINGS(_s, _)                                                                     \
    ACTION_SETTING(_s, l);                                                                         \
    ACTION_SETTING(_s, r);                                                                         \
    ACTION_SETTING(_s, t);                                                                         \
    ACTION_SETTING(_s, b);                                                                         \
    ACTION_SETTING(_s, c);                                                                         \
    ACTION_SETTING(_s, p)

LISTIFY(SOURCES, SOURCE_SETTINGS, (;));

/* How fast edge scroll inertia slows down, for every edge. */
#define DECAY_MIN 900
#define DECAY_MAX 995
INT_SETTING(act_inertia_decay, "act_inertia_decay", 980, DECAY_MIN, DECAY_MAX);
static struct zmk_custom_setting_value decay_default;

#define SOURCE_ROW(_s, _)                                                                          \
    {&act_##_s##l, &act_##_s##r, &act_##_s##t, &act_##_s##b, &act_##_s##c, &act_##_s##p}

static const struct zmk_custom_setting *const action_settings[SOURCES][EDGES] = {
    LISTIFY(SOURCES, SOURCE_ROW, (, ))};

/*
 * The defaults, as the web UI shows them: the devicetree type and amounts.
 * Bindings stay 0, which keeps the devicetree bindings. The library keeps a
 * pointer to each, so they are static.
 */
static struct zmk_custom_setting_value action_defaults[SOURCES][EDGES];

static void install_action_defaults(void) {
    decay_default = ZMK_CUSTOM_SETTING_VALUE_INT32(
        CLAMP(iqs9151_edge_inertia_decay_get(), DECAY_MIN, DECAY_MAX));
    (void)zmk_custom_setting_set_default(&act_inertia_decay, &decay_default);

    for (uint8_t s = 0; s < SOURCES; s++) {
        for (uint8_t e = 0; e < EDGES; e++) {
            struct iqs9151_edge_action action;
            if (iqs9151_edge_action_get_default(s, e, &action) < 0) {
                continue;
            }
            struct zmk_custom_setting_value *value = &action_defaults[s][e];
            uint8_t *p = value->bytes_value;

            *value = (struct zmk_custom_setting_value){.type = ZMK_CUSTOM_SETTING_VALUE_TYPE_BYTES};
            p[0] = ACTION_BLOB_VERSION;
            p[1] = action.type;
            sys_put_le16(action.amount > 0 ? action.amount : 100, &p[2]);
            p[4] = (action.reverse ? BIT(0) : 0) | (action.inertia ? BIT(1) : 0);
            value->size = ACTION_SIZE(e < SWIPE_EDGES ? 3 : 2);
            (void)zmk_custom_setting_set_default(action_settings[s][e], value);
        }
    }
}

/* The output behavior of a runtime combo, or no binding when it has none. */
static void read_combo_binding(uint32_t index, struct zmk_behavior_binding *binding) {
    *binding = (struct zmk_behavior_binding){0};
#if IS_ENABLED(CONFIG_ZMK_RUNTIME_COMBO)
    struct zmk_runtime_combo_config combo;

    if (zmk_runtime_combo_read(index, &combo) == 0 && combo.enabled && combo.key_position_len > 0) {
        *binding = combo.behavior;
        return;
    }
#endif
    LOG_WRN("Edge combo %u is unavailable", index);
}

/*
 * The binding stored at p. The library checks behavior settings when they are
 * written, but not bindings inside bytes, so check them here.
 */
static void read_binding(const uint8_t *p, const struct zmk_behavior_binding *fallback,
                         struct zmk_behavior_binding *binding) {
    const uint16_t behavior_id = sys_get_le16(p);
    const uint32_t param1 = sys_get_le32(p + 2);
    const uint32_t param2 = sys_get_le32(p + 6);

    *binding = *fallback;
    if (behavior_id == 0) {
        return;
    }
    if (behavior_id == IQS9151_SETTINGS_COMBO_BEHAVIOR_ID) {
        read_combo_binding(param1, binding);
        return;
    }
    const char *name = zmk_behavior_find_behavior_name_from_local_id(behavior_id);
    if (name == NULL) {
        LOG_WRN("Unknown behavior %u for an edge", behavior_id);
        return;
    }
    const struct zmk_behavior_binding stored = {
#if IS_ENABLED(CONFIG_ZMK_BEHAVIOR_LOCAL_IDS_IN_BINDINGS)
        .local_id = behavior_id,
#endif
        .behavior_dev = name,
        .param1 = param1,
        .param2 = param2,
    };
    if (zmk_behavior_validate_binding(&stored) < 0) {
        LOG_WRN("Invalid parameters for edge behavior %s", name);
        return;
    }
    *binding = stored;
}

/* The stored action, or the devicetree default when none is stored. */
static void read_action(const struct zmk_custom_setting *setting, uint8_t edge,
                        const struct iqs9151_edge_action *defaults,
                        struct iqs9151_edge_action *action) {
    struct zmk_custom_setting_value value;
    const size_t bindings = edge < SWIPE_EDGES ? 3 : 2;
    const uint8_t *p = value.bytes_value;

    *action = *defaults;
    if (action->amount == 0) {
        action->amount = 100;
    }
    if (zmk_custom_setting_read(setting, &value) != 0 || value.size != ACTION_SIZE(bindings) ||
        p[0] != ACTION_BLOB_VERSION) {
        return;
    }
    *action = (struct iqs9151_edge_action){
        .type = p[1],
        .amount = sys_get_le16(&p[2]),
        .reverse = (p[4] & BIT(0)) != 0,
        .inertia = (p[4] & BIT(1)) != 0,
    };
    p += ACTION_HEAD_SIZE;
    read_binding(p, &defaults->bindings[0], &action->bindings[0]);
    read_binding(p + ACTION_BINDING_SIZE, &defaults->bindings[1], &action->bindings[1]);
    if (bindings == 3) {
        read_binding(p + 2 * ACTION_BINDING_SIZE, &defaults->swipe, &action->swipe);
    }
}

#if IS_ENABLED(CONFIG_ZMK_IQS9151_SETTINGS_TEST_STORED_ACTIONS)
/* See tests/edge_actions. */
static uint8_t *put_binding(uint8_t *p, uint16_t behavior_id, uint32_t param1, uint32_t param2) {
    sys_put_le16(behavior_id, p);
    sys_put_le32(param1, p + 2);
    sys_put_le32(param2, p + 6);
    return p + ACTION_BINDING_SIZE;
}

static void store_test_actions(void) {
    const uint16_t kp = zmk_behavior_get_local_id("key_press");
    struct zmk_custom_setting_value value = {.type = ZMK_CUSTOM_SETTING_VALUE_TYPE_BYTES};
    uint8_t *p = value.bytes_value;

    /* Top: once, reversed, A up, devicetree down, B on a swipe. */
    p[0] = ACTION_BLOB_VERSION;
    p[1] = IQS9151_EDGE_ACTION_ONCE;
    sys_put_le16(50, &p[2]);
    p[4] = BIT(0);
    p = put_binding(p + ACTION_HEAD_SIZE, kp, 0x070004, 0);
    p = put_binding(p, 0, 0, 0);
    p = put_binding(p, kp, 0x070005, 0);
    value.size = p - value.bytes_value;
    (void)zmk_custom_setting_write(&act_0t, &value, ZMK_CUSTOM_SETTING_WRITE_MODE_MEMORY);

    /* Circle: steps with inertia; the up key is not a key, so it is dropped. */
    p = value.bytes_value;
    p[1] = IQS9151_EDGE_ACTION_STEP;
    sys_put_le16(30, &p[2]);
    p[4] = BIT(1);
    p = put_binding(p + ACTION_HEAD_SIZE, kp, UINT32_MAX, 0);
    p = put_binding(p, kp, 0x070006, 0);
    value.size = p - value.bytes_value;
    (void)zmk_custom_setting_write(&act_0c, &value, ZMK_CUSTOM_SETTING_WRITE_MODE_MEMORY);

    /* Bottom: the wrong size, so the devicetree action stays. */
    value.size = ACTION_SIZE(2);
    (void)zmk_custom_setting_write(&act_0b, &value, ZMK_CUSTOM_SETTING_WRITE_MODE_MEMORY);
}
#else
static void store_test_actions(void) {}
#endif

static void apply_actions(void) {
    const int32_t decay = read_int(&act_inertia_decay, decay_default.int32_value);
    LOG_DBG("inertia decay %d", decay);
    if (iqs9151_edge_inertia_decay_set((uint16_t)decay) < 0) {
        LOG_WRN("Failed to apply edge inertia decay %d", decay);
    }

    for (uint8_t s = 0; s < SOURCES; s++) {
        for (uint8_t e = 0; e < EDGES; e++) {
            struct iqs9151_edge_action defaults = {0};
            struct iqs9151_edge_action action;

            (void)iqs9151_edge_action_get_default(s, e, &defaults);
            read_action(action_settings[s][e], e, &defaults, &action);

            LOG_DBG("edge %u/%u: type %u amount %u rev %d inertia %d up %s down %s swipe %s", s, e,
                    action.type, action.amount, action.reverse, action.inertia,
                    action.bindings[0].behavior_dev ? action.bindings[0].behavior_dev : "-",
                    action.bindings[1].behavior_dev ? action.bindings[1].behavior_dev : "-",
                    action.swipe.behavior_dev ? action.swipe.behavior_dev : "-");
            int ret = iqs9151_edge_action_set(s, e, &action);
            if (ret < 0) {
                LOG_WRN("Failed to apply edge action %u/%u (%d)", s, e, ret);
            }
        }
    }
}

#else

static void apply_actions(void) {}
static void install_action_defaults(void) {}
static void store_test_actions(void) {}

#endif

/* ------------------------------------------------------------------------ */

int iqs9151_settings_edges_apply(void) {
    apply_zones();
    apply_actions();
    return 0;
}

/* Runs after the drivers and processors start, before settings are loaded. */
static int edge_settings_init(void) {
    install_zone_defaults();
    install_action_defaults();
    return 0;
}

SYS_INIT(edge_settings_init, APPLICATION, CONFIG_APPLICATION_INIT_PRIORITY);

static int edge_settings_listener(const zmk_event_t *eh) {
    const struct zmk_custom_setting_changed *changed = as_zmk_custom_setting_changed(eh);

    /* Combo edits change what edges that run a combo do. */
    if (changed != NULL &&
        strcmp(changed->setting->custom_subsystem_id, IQS9151_SETTINGS_SUBSYSTEM_ID) != 0 &&
        strcmp(changed->setting->custom_subsystem_id, "cormoran__runtime_combo") != 0) {
        return ZMK_EV_EVENT_BUBBLE;
    }

    if (as_zmk_custom_settings_initialized(eh) != NULL) {
        store_test_actions();
    }
    iqs9151_settings_edges_apply();
    return ZMK_EV_EVENT_BUBBLE;
}

ZMK_LISTENER(iqs9151_edge_settings, edge_settings_listener);
ZMK_SUBSCRIPTION(iqs9151_edge_settings, zmk_custom_settings_initialized);
ZMK_SUBSCRIPTION(iqs9151_edge_settings, zmk_custom_setting_changed);

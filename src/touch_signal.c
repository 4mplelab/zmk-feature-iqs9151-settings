/*
 * SPDX-License-Identifier: MIT
 *
 * Samples the touch signal of this half's IQS9151 while the web UI asks for
 * it, keeps the highest peak of the touches in the middle and the lowest at the
 * edges, and brings every half's numbers to the central. See touch_signal.h.
 */

#include <zephyr/devicetree.h>
#include <zephyr/kernel.h>
#include <zephyr/logging/log.h>
#include <zephyr/sys/util.h>

#include <errno.h>
#include <string.h>

#include <zmk/event_manager.h>
#include <simplelab/iqs9151-settings/touch_signal.h>

#if DT_HAS_COMPAT_STATUS_OKAY(azoteq_iqs9151)
#include <zmk/iqs9151_touch.h>
#define HAS_LOCAL_PAD 1
#else
#define HAS_LOCAL_PAD 0
#endif

#define IS_CENTRAL (!IS_ENABLED(CONFIG_ZMK_SPLIT) || IS_ENABLED(CONFIG_ZMK_SPLIT_ROLE_CENTRAL))
#define USE_RELAY (IS_ENABLED(CONFIG_ZMK_SPLIT) && IS_ENABLED(CONFIG_ZMK_SPLIT_RELAY_EVENT))

LOG_MODULE_DECLARE(zmk, CONFIG_ZMK_LOG_LEVEL);

/* How long one request keeps sampling, and how often. */
#define MONITOR_MS 3000
#define SAMPLE_MS 100
/* A peripheral resends unchanged numbers this often, so the central sees it is alive. */
#define REPORT_REFRESH_MS 500

/* ---- Relay events (central <-> peripheral) ---- */

#if USE_RELAY
#if IS_CENTRAL
#include <zmk/split/central.h>
#endif

#define TOUCH_RELAY_VERSION 1

/* Central to peripherals: keep sampling; reset clears the middle/edge record. */
struct iqs9151_touch_monitor {
    uint8_t source;
    uint8_t version;
    uint8_t reset;
} __packed;

/* Peripheral to central: the latest numbers. */
struct iqs9151_touch_report {
    uint8_t source;
    uint8_t version;
    uint8_t touching;
    uint8_t ati_state;
    uint16_t peak_permille;
    uint16_t center_max_permille;
    uint16_t edge_min_permille;
    uint16_t compensation_max;
    uint8_t applied_touch;
    uint8_t reserved;
    uint16_t applied_ati;
    uint16_t seq;
} __packed;

ZMK_EVENT_DECLARE(iqs9151_touch_monitor);
ZMK_EVENT_IMPL(iqs9151_touch_monitor);
ZMK_EVENT_DECLARE(iqs9151_touch_report);
ZMK_EVENT_IMPL(iqs9151_touch_report);

ZMK_RELAY_EVENT_CENTRAL_TO_PERIPHERAL(iqs9151_touch_monitor, Itm, source)
ZMK_RELAY_EVENT_HANDLE(iqs9151_touch_monitor, Itm, source)
ZMK_RELAY_EVENT_PERIPHERAL_TO_CENTRAL(iqs9151_touch_report, Itr, source)
ZMK_RELAY_EVENT_HANDLE(iqs9151_touch_report, Itr, source)
#endif

/* ---- Sampling on this half ---- */

#if HAS_LOCAL_PAD

#define IQS9151_DEVICE_AND_COMMA(node_id) DEVICE_DT_GET(node_id),

static const struct device *const pads[] = {
    DT_FOREACH_STATUS_OKAY(azoteq_iqs9151, IQS9151_DEVICE_AND_COMMA)};

static struct k_spinlock local_lock;
static struct iqs9151_touch_signal_record local;
static int64_t monitor_until_ms;
static bool reset_requested;

/* The touch in progress: its highest peak and where it was. */
static uint16_t session_peak;
static bool session_at_edge;
static uint16_t last_signal_seq;
static int64_t last_report_ms;

static bool at_edge(const struct iqs9151_touch_signal *signal) {
    const uint32_t span_x = signal->max_x > signal->min_x ? signal->max_x - signal->min_x : 0;
    const uint32_t span_y = signal->max_y > signal->min_y ? signal->max_y - signal->min_y : 0;
    const uint32_t margin_x = span_x * IQS9151_TOUCH_SIGNAL_EDGE_PERCENT / 100U;
    const uint32_t margin_y = span_y * IQS9151_TOUCH_SIGNAL_EDGE_PERCENT / 100U;

    return signal->x <= signal->min_x + margin_x || signal->x + margin_x >= signal->max_x ||
           signal->y <= signal->min_y + margin_y || signal->y + margin_y >= signal->max_y;
}

static void end_session(struct iqs9151_touch_signal_record *record) {
    if (session_peak == 0U) {
        return;
    }
    if (session_at_edge) {
        record->edge_min_permille = record->edge_min_permille == 0U
                                        ? session_peak
                                        : MIN(record->edge_min_permille, session_peak);
    } else {
        record->center_max_permille = MAX(record->center_max_permille, session_peak);
    }
    session_peak = 0U;
}

static void publish_local(const struct iqs9151_touch_signal_record *record, int64_t now_ms);

static void sample_work_cb(struct k_work *work);
static K_WORK_DELAYABLE_DEFINE(sample_work, sample_work_cb);

static void sample_work_cb(struct k_work *work) {
    ARG_UNUSED(work);
    const int64_t now_ms = k_uptime_get();
    const struct device *pad = NULL;

    for (size_t i = 0; i < ARRAY_SIZE(pads); i++) {
        if (device_is_ready(pads[i])) {
            pad = pads[i];
            break;
        }
    }

    k_spinlock_key_t key = k_spin_lock(&local_lock);
    const bool active = now_ms < monitor_until_ms;
    const bool reset = reset_requested;
    reset_requested = false;
    struct iqs9151_touch_signal_record record = local;
    k_spin_unlock(&local_lock, key);

    if (reset) {
        record.center_max_permille = 0U;
        record.edge_min_permille = 0U;
        session_peak = 0U;
    }

    if (pad != NULL) {
        struct iqs9151_touch_signal signal;
        struct iqs9151_touch_status status;

        if (active) {
            iqs9151_touch_signal_monitor(pad, SAMPLE_MS * 3);
        }
        if (iqs9151_touch_signal_get(pad, &signal) == 0 && signal.seq != last_signal_seq) {
            last_signal_seq = signal.seq;
            if (signal.touching) {
                if (signal.peak_permille >= session_peak) {
                    session_peak = signal.peak_permille;
                    session_at_edge = at_edge(&signal);
                }
            } else {
                end_session(&record);
            }
            record.touching = signal.touching;
            record.peak_permille = signal.touching ? signal.peak_permille : 0U;
        }
        if (iqs9151_touch_status_get(pad, &status) == 0) {
            record.ati_state = status.ati_state;
            record.compensation_max = status.compensation_max;
            record.applied_touch = status.applied.touch_set;
            record.applied_ati = status.applied.ati_target;
        }
        record.known = true;
    }

    const bool changed = memcmp(&record, &local, sizeof(record)) != 0;
    if (changed) {
        record.seq++;
    }
    key = k_spin_lock(&local_lock);
    local = record;
    k_spin_unlock(&local_lock, key);

    if (changed || (now_ms - last_report_ms) >= REPORT_REFRESH_MS) {
        last_report_ms = now_ms;
        publish_local(&record, now_ms);
    }

    if (active) {
        k_work_schedule(&sample_work, K_MSEC(SAMPLE_MS));
    } else if (record.touching) {
        /* Sampling stopped mid-touch: the next poll starts a fresh touch. */
        session_peak = 0U;
    }
}

static void monitor_local(bool reset) {
    k_spinlock_key_t key = k_spin_lock(&local_lock);
    monitor_until_ms = k_uptime_get() + MONITOR_MS;
    reset_requested = reset_requested || reset;
    k_spin_unlock(&local_lock, key);
    k_work_schedule(&sample_work, K_NO_WAIT);
}

#else

static void monitor_local(bool reset) { ARG_UNUSED(reset); }

#endif /* HAS_LOCAL_PAD */

/* ---- The central's view of every half ---- */

#if IS_CENTRAL

static struct k_spinlock slots_lock;
static struct iqs9151_touch_signal_record slots[IQS9151_TOUCH_SIGNAL_SOURCES];
static int64_t slot_updated_ms[IQS9151_TOUCH_SIGNAL_SOURCES];

static void store_slot(uint8_t source, const struct iqs9151_touch_signal_record *record,
                       int64_t now_ms) {
    if (source >= IQS9151_TOUCH_SIGNAL_SOURCES) {
        return;
    }
    k_spinlock_key_t key = k_spin_lock(&slots_lock);
    slots[source] = *record;
    slot_updated_ms[source] = now_ms;
    k_spin_unlock(&slots_lock, key);
}

int iqs9151_touch_signal_poll(uint8_t source, bool reset,
                              struct iqs9151_touch_signal_record *record, uint32_t *age_ms) {
    if (source >= IQS9151_TOUCH_SIGNAL_SOURCES || record == NULL || age_ms == NULL) {
        return -EINVAL;
    }

    monitor_local(reset && source == 0U);
#if USE_RELAY
    if (source != 0U) {
        raise_iqs9151_touch_monitor((struct iqs9151_touch_monitor){
            .source = ZMK_RELAY_EVENT_SOURCE_SELF,
            .version = TOUCH_RELAY_VERSION,
            .reset = reset,
        });
    }
#endif

    k_spinlock_key_t key = k_spin_lock(&slots_lock);
    *record = slots[source];
    const int64_t updated_ms = slot_updated_ms[source];
    k_spin_unlock(&slots_lock, key);

    *age_ms = record->known ? (uint32_t)MIN(k_uptime_get() - updated_ms, UINT32_MAX) : UINT32_MAX;
    return 0;
}

#if HAS_LOCAL_PAD
static void publish_local(const struct iqs9151_touch_signal_record *record, int64_t now_ms) {
    store_slot(0U, record, now_ms);
}
#endif

#if USE_RELAY
static int on_touch_report(const zmk_event_t *eh) {
    const struct iqs9151_touch_report *report = as_iqs9151_touch_report(eh);

    if (report == NULL || report->source == ZMK_RELAY_EVENT_SOURCE_SELF ||
        report->version != TOUCH_RELAY_VERSION) {
        return ZMK_EV_EVENT_BUBBLE;
    }

    const struct iqs9151_touch_signal_record record = {
        .known = true,
        .touching = report->touching != 0U,
        .peak_permille = report->peak_permille,
        .center_max_permille = report->center_max_permille,
        .edge_min_permille = report->edge_min_permille,
        .ati_state = report->ati_state,
        .compensation_max = report->compensation_max,
        .applied_touch = report->applied_touch,
        .applied_ati = report->applied_ati,
        .seq = report->seq,
    };
    store_slot(report->source, &record, k_uptime_get());
    return ZMK_EV_EVENT_HANDLED;
}

ZMK_LISTENER(iqs9151_touch_report_central, on_touch_report);
ZMK_SUBSCRIPTION(iqs9151_touch_report_central, iqs9151_touch_report);
#endif

#else /* peripheral */

#if HAS_LOCAL_PAD
static void publish_local(const struct iqs9151_touch_signal_record *record, int64_t now_ms) {
    ARG_UNUSED(now_ms);
#if USE_RELAY
    raise_iqs9151_touch_report((struct iqs9151_touch_report){
        .source = ZMK_RELAY_EVENT_SOURCE_SELF,
        .version = TOUCH_RELAY_VERSION,
        .touching = record->touching,
        .ati_state = record->ati_state,
        .peak_permille = record->peak_permille,
        .center_max_permille = record->center_max_permille,
        .edge_min_permille = record->edge_min_permille,
        .compensation_max = record->compensation_max,
        .applied_touch = record->applied_touch,
        .applied_ati = record->applied_ati,
        .seq = record->seq,
    });
#else
    ARG_UNUSED(record);
#endif
}
#endif

#if USE_RELAY
static int on_touch_monitor(const zmk_event_t *eh) {
    const struct iqs9151_touch_monitor *request = as_iqs9151_touch_monitor(eh);

    if (request == NULL || request->source == ZMK_RELAY_EVENT_SOURCE_SELF ||
        request->version != TOUCH_RELAY_VERSION) {
        return ZMK_EV_EVENT_BUBBLE;
    }
    monitor_local(request->reset != 0U);
    return ZMK_EV_EVENT_HANDLED;
}

ZMK_LISTENER(iqs9151_touch_monitor_peripheral, on_touch_monitor);
ZMK_SUBSCRIPTION(iqs9151_touch_monitor_peripheral, iqs9151_touch_monitor);
#endif

#endif /* IS_CENTRAL */

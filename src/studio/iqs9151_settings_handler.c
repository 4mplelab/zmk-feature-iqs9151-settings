#include <pb_decode.h>
#include <pb_encode.h>
#include <zephyr/sys/util.h>
#include <zmk/studio/custom.h>
#include <simplelab/iqs9151-settings/iqs9151_settings.pb.h>

#if IS_ENABLED(CONFIG_ZMK_INPUT_PROCESSOR_DYNAMIC_SCALER)
#include <zmk/zip_dynamic_scaler.h>
#endif
#if IS_ENABLED(CONFIG_ZMK_IQS9151_SETTINGS_TOUCH)
#include <simplelab/iqs9151-settings/touch_signal.h>
#endif

#include <zephyr/logging/log.h>
LOG_MODULE_DECLARE(zmk, CONFIG_ZMK_LOG_LEVEL);

static struct zmk_rpc_custom_subsystem_meta iqs9151_settings_subsystem_meta = {
    ZMK_RPC_CUSTOM_SUBSYSTEM_UI_URLS("https://4mplelab.github.io/zmk-feature-iqs9151-settings/"),
    // Unsecured is suggested by default to avoid unlocking in un-reliable
    // environments.
    // The web template already implements the unlock prompt/retry flow (see
    // web/src/App.tsx), so switching this to ZMK_STUDIO_RPC_HANDLER_SECURED
    // requires no web changes.
    .security = ZMK_STUDIO_RPC_HANDLER_UNSECURED,
};

ZMK_RPC_CUSTOM_SUBSYSTEM(simplelab__iqs9151_settings, &iqs9151_settings_subsystem_meta,
                         iqs9151_settings_rpc_handle_request);

ZMK_RPC_CUSTOM_SUBSYSTEM_RESPONSE_BUFFER(simplelab__iqs9151_settings,
                                         simplelab_iqs9151_settings_Response);

static int handle_set_pointer_speed(const simplelab_iqs9151_settings_SetPointerSpeedRequest *req,
                                    simplelab_iqs9151_settings_Response *resp);
static void fill_pointer_speed(simplelab_iqs9151_settings_Response *resp);
static int handle_get_touch_signal(const simplelab_iqs9151_settings_GetTouchSignalRequest *req,
                                   simplelab_iqs9151_settings_Response *resp);

static bool iqs9151_settings_rpc_handle_request(const zmk_custom_CallRequest *raw_request,
                                                pb_callback_t *encode_response) {
    simplelab_iqs9151_settings_Response *resp = ZMK_RPC_CUSTOM_SUBSYSTEM_RESPONSE_BUFFER_ALLOCATE(
        simplelab__iqs9151_settings, encode_response);

    simplelab_iqs9151_settings_Request req = simplelab_iqs9151_settings_Request_init_zero;

    pb_istream_t req_stream =
        pb_istream_from_buffer(raw_request->payload.bytes, raw_request->payload.size);
    if (!pb_decode(&req_stream, simplelab_iqs9151_settings_Request_fields, &req)) {
        LOG_WRN("Failed to decode iqs9151_settings request: %s", PB_GET_ERROR(&req_stream));
        simplelab_iqs9151_settings_ErrorResponse err =
            simplelab_iqs9151_settings_ErrorResponse_init_zero;
        snprintf(err.message, sizeof(err.message), "Failed to decode request");
        resp->which_response_type = simplelab_iqs9151_settings_Response_error_tag;
        resp->response_type.error = err;
        return true;
    }

    int rc = 0;
    switch (req.which_request_type) {
    case simplelab_iqs9151_settings_Request_get_pointer_speed_tag:
        fill_pointer_speed(resp);
        break;
    case simplelab_iqs9151_settings_Request_set_pointer_speed_tag:
        rc = handle_set_pointer_speed(&req.request_type.set_pointer_speed, resp);
        break;
    case simplelab_iqs9151_settings_Request_get_touch_signal_tag:
        rc = handle_get_touch_signal(&req.request_type.get_touch_signal, resp);
        break;
    default:
        LOG_WRN("Unsupported iqs9151_settings request type: %d", req.which_request_type);
        rc = -1;
    }

    if (rc != 0) {
        simplelab_iqs9151_settings_ErrorResponse err =
            simplelab_iqs9151_settings_ErrorResponse_init_zero;
        snprintf(err.message, sizeof(err.message), "Failed to process request");
        resp->which_response_type = simplelab_iqs9151_settings_Response_error_tag;
        resp->response_type.error = err;
    }
    return true;
}

/*
 * Cursor speed lives in the driver's dynamic scaler on the central, one group
 * per half: source N uses its N-th cursor group (ZDS_XY, ZDS_XY_1, ...). The
 * scaler saves the values itself. Without the scaler the list is empty.
 */
static uint8_t pointer_speed_count(void) {
#if IS_ENABLED(CONFIG_ZMK_INPUT_PROCESSOR_DYNAMIC_SCALER)
    return MIN(zmk_zip_dynamic_scaler_xy_group_count(),
               ARRAY_SIZE(((simplelab_iqs9151_settings_PointerSpeedResponse *)0)->speeds));
#else
    return 0;
#endif
}

static void fill_pointer_speed(simplelab_iqs9151_settings_Response *resp) {
    simplelab_iqs9151_settings_PointerSpeedResponse result =
        simplelab_iqs9151_settings_PointerSpeedResponse_init_zero;

#if IS_ENABLED(CONFIG_ZMK_INPUT_PROCESSOR_DYNAMIC_SCALER)
    result.min_x10 = CONFIG_ZMK_INPUT_PROCESSOR_DYNAMIC_SCALER_MIN_SCALE_X10;
    result.max_x10 = CONFIG_ZMK_INPUT_PROCESSOR_DYNAMIC_SCALER_MAX_SCALE_X10;
    result.default_scale_x10 = CONFIG_ZMK_INPUT_PROCESSOR_DYNAMIC_SCALER_DEFAULT_SCALE_X10;
    for (uint8_t n = 0; n < pointer_speed_count(); n++) {
        result.speeds[n].source = n;
        result.speeds[n].scale_x10 =
            zmk_zip_dynamic_scaler_get_scale_x10(zmk_zip_dynamic_scaler_xy_group(n));
    }
    result.speeds_count = pointer_speed_count();
#endif

    resp->which_response_type = simplelab_iqs9151_settings_Response_pointer_speed_tag;
    resp->response_type.pointer_speed = result;
}

static int handle_set_pointer_speed(const simplelab_iqs9151_settings_SetPointerSpeedRequest *req,
                                    simplelab_iqs9151_settings_Response *resp) {
#if IS_ENABLED(CONFIG_ZMK_INPUT_PROCESSOR_DYNAMIC_SCALER)
    if (req->source >= pointer_speed_count() ||
        req->scale_x10 < CONFIG_ZMK_INPUT_PROCESSOR_DYNAMIC_SCALER_MIN_SCALE_X10 ||
        req->scale_x10 > CONFIG_ZMK_INPUT_PROCESSOR_DYNAMIC_SCALER_MAX_SCALE_X10) {
        return -EINVAL;
    }
    int ret = zmk_zip_dynamic_scaler_set_scale_x10(
        zmk_zip_dynamic_scaler_xy_group((uint8_t)req->source), (uint16_t)req->scale_x10);
    if (ret < 0) {
        return ret;
    }
    fill_pointer_speed(resp);
    return 0;
#else
    ARG_UNUSED(req);
    ARG_UNUSED(resp);
    return -ENOTSUP;
#endif
}

static int handle_get_touch_signal(const simplelab_iqs9151_settings_GetTouchSignalRequest *req,
                                   simplelab_iqs9151_settings_Response *resp) {
    simplelab_iqs9151_settings_TouchSignalResponse result =
        simplelab_iqs9151_settings_TouchSignalResponse_init_zero;

    result.source = req->source;
#if IS_ENABLED(CONFIG_ZMK_IQS9151_SETTINGS_TOUCH)
    struct iqs9151_touch_signal_record record;
    uint32_t age_ms;

    if (req->source > UINT8_MAX ||
        iqs9151_touch_signal_poll((uint8_t)req->source, req->reset, &record, &age_ms) != 0) {
        return -EINVAL;
    }
    result.known = record.known;
    result.age_ms = age_ms;
    result.touching = record.touching;
    result.peak_permille = record.peak_permille;
    result.center_max_permille = record.center_max_permille;
    result.edge_min_permille = record.edge_min_permille;
    result.ati_state = record.ati_state;
    result.compensation_max = record.compensation_max;
    result.applied_touch = record.applied_touch;
    result.applied_ati = record.applied_ati;
    result.seq = record.seq;
#endif

    resp->which_response_type = simplelab_iqs9151_settings_Response_touch_signal_tag;
    resp->response_type.touch_signal = result;
    return 0;
}

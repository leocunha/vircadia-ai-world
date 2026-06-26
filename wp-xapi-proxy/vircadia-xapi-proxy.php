<?php
/**
 * Plugin Name: Vircadia xAPI Proxy
 * Description: REST endpoint POST /wp-json/vircadia/v1/xapi — accepts world events
 *              from the Babylon.js / Vircadia iframe (logged-in LearnPress learner)
 *              and forwards xAPI statements to the Veracity LRS server-side.
 *              LRS credentials never reach client-side JS.
 * Version: 1.0.0
 * Network: true
 */

if ( ! defined( 'ABSPATH' ) ) { exit; }

// ── Route registration ───────────────────────────────────────────────────────
add_action( 'rest_api_init', function () {
    register_rest_route( 'vircadia/v1', '/xapi', array(
        'methods'             => 'POST',
        'callback'            => 'vircadia_xapi_proxy',
        // Auth is verified inside the callback (logged-in WP user via cookie+nonce).
        'permission_callback' => '__return_true',
    ) );
} );

// ── Expose the REST nonce to the page/iframe so the Vircadia world client (and
//    manual browser testing) can authenticate. Logged-in users on vrschool only.
add_action( 'wp_footer', function () {
    $host = preg_replace( '/^www\./', '', strtolower( $_SERVER['HTTP_HOST'] ?? '' ) );
    if ( ! is_user_logged_in() ) { return; }
    if ( strpos( $host, 'vrschool.online' ) === false ) { return; }
    printf(
        '<script>window.__wpNonce=%s;window.__vircadiaXapiUrl=%s;</script>' . "\n",
        wp_json_encode( wp_create_nonce( 'wp_rest' ) ),
        wp_json_encode( rest_url( 'vircadia/v1/xapi' ) )
    );
}, 5 );

/**
 * Resolve the Veracity LRS endpoint + Basic-auth creds for the current site.
 * Reuses SLS_LRS_MAP (defined in wp-config.php) so no extra constants are needed.
 *
 * @return array|null  [ endpoint, key, secret ] or null if not configured.
 */
function vircadia_resolve_lrs() {
    if ( ! defined( 'SLS_LRS_MAP' ) ) {
        return null;
    }
    $host = strtolower( $_SERVER['HTTP_HOST'] ?? '' );
    $host = preg_replace( '/^www\./', '', $host );
    $map  = SLS_LRS_MAP;
    if ( isset( $map[ $host ] ) ) {
        return $map[ $host ];
    }
    $domain = preg_replace( '/^www\./', '', strtolower(
        (string) parse_url( get_site_url(), PHP_URL_HOST )
    ) );
    return $map[ $domain ] ?? null;
}

/**
 * POST /wp-json/vircadia/v1/xapi
 */
function vircadia_xapi_proxy( WP_REST_Request $req ) {

    // 1. Caller must be a logged-in learner (cookie + X-WP-Nonce).
    $user = wp_get_current_user();
    if ( ! $user || ! $user->ID ) {
        return new WP_Error( 'unauthenticated', 'Login required', array( 'status' => 401 ) );
    }

    // 2. Validate verb against an allow-list.
    $verb_id = sanitize_text_field( (string) $req->get_param( 'verb' ) );
    $allowed_verbs = array(
        'http://adlnet.gov/expapi/verbs/experienced',
        'http://adlnet.gov/expapi/verbs/interacted',
        'http://adlnet.gov/expapi/verbs/progressed',
        'http://www.tincanapi.com/verbs/exited',
    );
    if ( ! in_array( $verb_id, $allowed_verbs, true ) ) {
        return new WP_Error( 'bad_verb', 'Verb not allowed', array( 'status' => 400 ) );
    }

    // 3. Validate the object (must be an Activity with an https id on our domains).
    $object = $req->get_param( 'object' );
    if ( ! is_array( $object ) || empty( $object['id'] ) ) {
        return new WP_Error( 'bad_object', 'Object with id required', array( 'status' => 400 ) );
    }
    $obj_id = esc_url_raw( (string) $object['id'] );
    if ( ! preg_match( '#^https://([\w-]+\.)*vrschool\.online/#', $obj_id ) ) {
        return new WP_Error( 'bad_object_id', 'Object id must be on vrschool.online', array( 'status' => 400 ) );
    }
    $clean_object = array(
        'objectType' => 'Activity',
        'id'         => $obj_id,
    );
    if ( isset( $object['definition'] ) && is_array( $object['definition'] ) ) {
        $clean_object['definition'] = $object['definition'];
    }

    // 4. Resolve LRS credentials (server-side only — never exposed to client).
    $lrs = vircadia_resolve_lrs();
    if ( ! $lrs ) {
        return new WP_Error( 'no_lrs', 'LRS not configured for this site', array( 'status' => 422 ) );
    }
    list( $lrs_endpoint, $lrs_key, $lrs_secret ) = $lrs;

    // 5. Build the xAPI statement.
    $session_id = sanitize_text_field( (string) $req->get_param( 'sessionId' ) );
    $statement = array(
        'actor' => array(
            'objectType' => 'Agent',
            'name'       => $user->display_name,
            'account'    => array(
                'homePage' => get_site_url(),
                'name'     => 'wp-user-' . $user->ID,
            ),
        ),
        'verb' => array(
            'id'      => $verb_id,
            'display' => array( 'en-US' => basename( $verb_id ) ),
        ),
        'object'    => $clean_object,
        'timestamp' => gmdate( 'c' ),
        'context'   => array(
            'platform'   => 'Vircadia World',
            'extensions' => array(
                'https://vrschool.online/ext/world-session' => $session_id,
            ),
        ),
    );

    // 6. POST to Veracity LRS.
    $lrs_url = rtrim( $lrs_endpoint, '/' ) . '/statements';
    $response = wp_remote_post( $lrs_url, array(
        'headers' => array(
            'Authorization'            => 'Basic ' . base64_encode( "{$lrs_key}:{$lrs_secret}" ),
            'Content-Type'             => 'application/json',
            'X-Experience-API-Version' => '1.0.3',
        ),
        'body'      => wp_json_encode( $statement ),
        'timeout'   => 10,
        'sslverify' => false,  // internal 127.0.0.1 endpoint has no public cert
    ) );

    if ( is_wp_error( $response ) ) {
        return new WP_Error( 'lrs_error', $response->get_error_message(), array( 'status' => 502 ) );
    }

    $code = (int) wp_remote_retrieve_response_code( $response );
    $body = json_decode( wp_remote_retrieve_body( $response ), true );

    return array(
        'ok'          => ( $code >= 200 && $code < 300 ),
        'lrs_status'  => $code,
        'statementId' => is_array( $body ) ? ( $body[0] ?? null ) : null,
    );
}

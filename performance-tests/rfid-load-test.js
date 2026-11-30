import http from 'k6/http';
import { check, sleep } from 'k6';
import { Trend, Counter, Rate } from 'k6/metrics';

const API_URL = 'https://jckhq7kvfb.execute-api.us-east-1.amazonaws.com/Prod/RFID/Scan';
const RIDE_ID = 'benchmark-rfid-001';

const operationDuration = new Trend('rfid_operation_duration');
const successfulOperations = new Counter('successful_rfid_operations');
const operationSuccess = new Rate('rfid_operation_success');

export const options = {
    vus: 1,
    duration: '30s',
    summaryTrendStats: ['avg', 'min', 'med', 'max', 'p(90)', 'p(95)', 'p(99)'],
};

export default function () {
    const visitorId = `K6-${__VU}-${__ITER}-${Date.now()}`;

    const headers = {
        'Content-Type': 'application/json',
    };

    const start = Date.now();

    const entry = http.post(
        API_URL,
        JSON.stringify({
            action: 'ENTRY',
            rideId: RIDE_ID,
            rideName: 'RFID Benchmark Test Ride',
            visitorId: visitorId,
            readerId: 'K6-READER-001',
        }),
        { headers }
    );

    const entryOK = check(entry, {
        'ENTRY returned 2xx': (r) => r.status >= 200 && r.status < 300,
    });

    if (entryOK) {
        const exit = http.post(
            API_URL,
            JSON.stringify({
                action: 'EXIT',
                rideId: RIDE_ID,
                rideName: 'RFID Benchmark Test Ride',
                visitorId: visitorId,
                readerId: 'K6-READER-001',
            }),
            { headers }
        );

        const exitOK = check(exit, {
            'EXIT returned 2xx': (r) => r.status >= 200 && r.status < 300,
        });

        operationSuccess.add(exitOK);

        if (exitOK) {
            operationDuration.add(Date.now() - start);
            successfulOperations.add(1);
        }
    } else {
        operationSuccess.add(false);
    }

    sleep(1);
}


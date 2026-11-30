
# Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
# SPDX-License-Identifier: MIT-0

import os
import json
import logging
import urllib.parse

import boto3
import botocore
import cv2

s3 = boto3.client("s3")

logger = logging.getLogger()
logger.setLevel(logging.INFO)


def scale_image(image):
    """Resize an image if its height exceeds 800 pixels."""

    height, width = image.shape[:2]
    logger.info("Original size: %sh x %sw", height, width)

    target_height = 800

    if height > target_height:
        scale = height / target_height
        image = cv2.resize(
            image,
            (int(width / scale), target_height)
        )

    logger.info("Processed size: %sh x %sw", image.shape[0], image.shape[1])
    return image


def lambda_handler(event, context):

    logger.info("Starting Chromakey handler")

    # Read the S3 event
    record = event["Records"][0]

    input_bucket_name = record["s3"]["bucket"]["name"]

    # S3 event keys are URL-encoded
    file_key = urllib.parse.unquote_plus(
        record["s3"]["object"]["key"]
    )

    output_bucket_name = os.environ["OUTPUT_BUCKET_NAME"]

    if not output_bucket_name:
        raise ValueError("OUTPUT_BUCKET_NAME is missing")

    # Accept common image formats
    extension = os.path.splitext(file_key)[1].lower()

    if extension not in [".jpg", ".jpeg", ".png"]:
        logger.info("Skipping unsupported file: %s", file_key)
        return {"status": "skipped", "file": file_key}

    # Preserve the folder structure and change the extension to PNG
    output_file_key = os.path.splitext(file_key)[0] + ".png"

    logger.info("Input bucket: %s", input_bucket_name)
    logger.info("Input file: %s", file_key)
    logger.info("Output bucket: %s", output_bucket_name)
    logger.info("Output file: %s", output_file_key)

    # Use fixed temporary paths
    local_input = "/tmp/input_image"
    local_output = "/tmp/output_image.png"

    # Download the original image
    s3.download_file(
        input_bucket_name,
        file_key,
        local_input
    )

    # Read HSV thresholds from environment variables
    lower_range = tuple(json.loads(os.environ["HSV_LOWER"]))
    upper_range = tuple(json.loads(os.environ["HSV_UPPER"]))

    logger.info("Lower HSV range: %s", lower_range)
    logger.info("Upper HSV range: %s", upper_range)

    # OpenCV reads images in BGR format
    image = cv2.imread(local_input)

    if image is None:
        raise ValueError("Unable to read input image: " + file_key)

    image = scale_image(image)

    # Convert BGR directly to HSV
    hsv = cv2.cvtColor(image, cv2.COLOR_BGR2HSV)

    # Convert BGR to BGRA to add an alpha channel
    image_alpha = cv2.cvtColor(image, cv2.COLOR_BGR2BGRA)

    # Identify green-screen pixels
    mask = cv2.inRange(
        hsv,
        lower_range,
        upper_range
    )

    # Invert mask: keep non-green pixels
    mask = cv2.bitwise_not(mask)

    # Apply transparency to green-screen pixels
    result = cv2.bitwise_and(
        image_alpha,
        image_alpha,
        mask=mask
    )

    # Save as PNG to preserve transparency
    if not cv2.imwrite(local_output, result):
        raise RuntimeError("Failed to save processed image")

    # Upload the processed image
    try:
        s3.upload_file(
            local_output,
            output_bucket_name,
            output_file_key,
            ExtraArgs={"ContentType": "image/png"}
        )
    except botocore.exceptions.ClientError:
        logger.exception("Failed to upload processed image")
        raise

    logger.info("Processed image uploaded successfully")

    return {
        "status": "success",
        "input": file_key,
        "output": output_file_key,
        "output_bucket": output_bucket_name
    }

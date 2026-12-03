const info = process.argv.length >= 3
    ? JSON.parse(process.argv[2])
    : {};

const objectCache = {};

let input = '';
process.stdin.on('data', d => {
    try {
        input += d.toString();
    } catch (err) {
        console.error(`Could not read input into string: ${err.message}`, err.stack);
        process.exit(1);
    }
});

process.stdin.on('end', async () => {
    const data = JSON.parse(input);
    const tagGroups = await getTagGroups();
    const changedObjects = [];

    for (let object of data.objects) {
        const changed = await updateObject(
            getObjectData(object),
            object,
            object._current ? getObjectData(object._current) : undefined,
            tagGroups
        );
        if (changed) changedObjects.push(object);
    }

    console.log(JSON.stringify({ objects: changedObjects }));

    if (!changedObjects.length) {
        console.error('No changes');
        process.exit(0);
    }
});

function getObjectData(object) {
    const objectData = JSON.parse(JSON.stringify(object[object._objecttype]));
    objectData._uuid = object._uuid;
    objectData._objecttype = object._objecttype;
    objectData._tags = object._tags;
    return objectData;
}

function getPluginConfiguration() {
    return info.config.plugin['custom-data-type-nfis-geometry'].config.nfisGeoservices;
}

function getWFSConfiguration(configuration, objectType) {
    const wfsConfiguration = configuration.wfs_configuration;
    return wfsConfiguration?.find(configuration => configuration.object_type === objectType);
}

async function updateObject(object, rootObject, currentObject, tagGroups) {
    let changed = false;

    const configuration = getPluginConfiguration();

    if (currentObject) addDataFromCurrentObject(object, currentObject);
    addToObjectCache(object);

    const values = getValues(object, configuration);

    const linkedObjectConfiguration = getLinkedObjectConfiguration(object._objecttype, configuration);
    if (linkedObjectConfiguration) return await updateLinkedObjects(object, values, linkedObjectConfiguration);

    const wfsConfiguration = getWFSConfiguration(configuration, object._objecttype);
    if (!wfsConfiguration) return;

    for (let fieldConfiguration of wfsConfiguration.geometry_fields) {
        const geometryFieldValues = await getFieldValues(object, values, fieldConfiguration.field_path.split('.'));
        const geometryIds = await getGeometryIds(geometryFieldValues);
        if (geometryIds.all.length && (!await isUniqueGeometryId(geometryIds, object._uuid))) {
            return throwErrorToFrontend('Eine oder mehrere Geometrien sind bereits mit anderen Objekten verknüpft.', 'multipleGeometryLinking');
        }

        await editGeometries(object, fieldConfiguration, geometryIds, values);
        if (currentObject) await deleteGeometries(fieldConfiguration, geometryIds, currentObject, values);
        if (rootObject) {
            if (await handleNewlyDrawnGeometries(rootObject, tagGroups, geometryIds, fieldConfiguration)) changed = true;
            if (cleanUpGeometryIds(rootObject, values, fieldConfiguration)) changed = true;
        }
    }

    return changed;
}

function getLinkedObjectConfiguration(objectType, configuration) {
    return configuration.linked_objects.find(entry => entry.object_type === objectType);
}

async function updateLinkedObjects(object, values, linkedObjectConfiguration) {
    const linkedObjects = await getFieldValues(object, values, linkedObjectConfiguration.link_field_name.split('.'));

    for (let linkedObject of linkedObjects) {
        await updateObject(linkedObject, undefined, undefined, undefined);
    }
}

function getGeometryIds(fieldValues) {
    const result = {
        all: [],
        newlyDrawn: [],
        replaced: {}
    };

    for (let fieldValue of fieldValues) {
        if (fieldValue?.geometry_ids?.length) {
            result.all = result.all.concat(fieldValue.geometry_ids.filter(value => value !== undefined));
        }
        if (fieldValue?.newly_drawn_geometry_ids?.length) {
            result.newlyDrawn = result.newlyDrawn.concat(fieldValue.newly_drawn_geometry_ids.filter(value => value !== undefined));
        }
        if (fieldValue?.replaced_geometry_ids) {
            Object.keys(fieldValue.replaced_geometry_ids).forEach(geometryId => {
                result.replaced[geometryId] = fieldValue.replaced_geometry_ids[geometryId];
            });
        }
    }

    return result;
}

async function cleanUpGeometryIds(rootObject, values, fieldConfiguration) {
    let changed = false;
    
    const fieldValues = await getFieldValues(rootObject[rootObject._objecttype], values, fieldConfiguration.field_path.split('.'));

    for (let fieldValue of fieldValues) {
        if (fieldValue?.newly_drawn_geometry_ids) {
            delete fieldValue.newly_drawn_geometry_ids;
            changed = true;
        }
        if (fieldValue?.replaced_geometry_ids) {
            delete fieldValue.replaced_geometry_ids;
            changed = true;
        }
    }

    return changed;
}

async function isUniqueGeometryId(geometryIds, uuid) {
    const url = info.api_url + '/api/v1/plugin/extension/custom-data-type-nfis-geometry/isUniqueGeometry?access_token=' + info.api_user_access_token;
    
    const requestBody = {
        geometryIds: geometryIds.all,
        objectUuid: uuid
    };

    try {
        const response = await fetch(url, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(requestBody)
        });
        if (!response.ok) throw JSON.stringify(await response.json());

        const json = await response.json();
        if (json.error) throw json.error;

        return json.result;
    } catch (err) {
        throwErrorToFrontend('Bei der Prüfung auf mehrfach verknüpfte Geometrien ist ein Fehler aufgetreten: ' + err.toString());
    }    
}

async function editGeometries(object, fieldConfiguration, geometryIds, values) {
    if (isSendingDataToGeoserverActivated(fieldConfiguration, geometryIds)) {
        const changeMap = await getChangeMap(object, fieldConfiguration, values);
        if (Object.keys(changeMap).length) {
            const requestXml = getEditRequestXml(geometryIds.all, changeMap, fieldConfiguration.edit_wfs_feature_type);
            await performEditTransaction(geometryIds.all, requestXml, fieldConfiguration);
        }
    }
}

async function deleteGeometries(fieldConfiguration, geometryIds, currentObject, values) {
    if (!currentObject) return;
    await markGeometriesAsReplaced(geometryIds, fieldConfiguration);
    const deletedGeometryIds = await getDeletedGeometryIds(geometryIds, currentObject, values, fieldConfiguration);
    if (deletedGeometryIds.length) await performDeleteTransaction(deletedGeometryIds, fieldConfiguration);
}

async function getDeletedGeometryIds(geometryIds, currentObject, values, fieldConfiguration) {
    const currentGeometryFieldValues = await getFieldValues(currentObject, values, fieldConfiguration.field_path.split('.'));
    const currentGeometryIds = await getGeometryIds(currentGeometryFieldValues);
    const replacedGeometryIds = Object.keys(geometryIds.replaced);
    return currentGeometryIds.all.filter(geometryId => {
        return !geometryIds.all.includes(geometryId) && !replacedGeometryIds.includes(geometryId);
    }).concat(replacedGeometryIds);
}

async function markGeometriesAsReplaced(geometryIds, fieldConfiguration) {
    const wfsReplacedByFieldName = getPluginConfiguration().wfs_replaced_by_field_name;
    const featureType = fieldConfiguration.edit_wfs_feature_type;

    for (let [replacedGeometryId, newGeometryId] of Object.entries(geometryIds.replaced)) {
        const requestXml = getMarkAsReplacedRequestXml(replacedGeometryId, newGeometryId, wfsReplacedByFieldName, featureType);
        await performEditTransaction([replacedGeometryId], requestXml, fieldConfiguration);
    }
}

function isSendingDataToGeoserverActivated(fieldConfiguration, geometryIds) {
    return fieldConfiguration.send_data_to_geoserver
        && fieldConfiguration.edit_wfs_url
        && geometryIds.all.length;
}

function addDataFromCurrentObject(object, currentObject) {
    for (let fieldName of Object.keys(object)) {
        if (!fieldName.startsWith('_reverse_nested')) continue;
        if (Array.isArray(object[fieldName])) {
            for (let i = 0; i < object[fieldName].length; i++) {
                if (!hasLinkedObjectData(object[fieldName][i])) {
                    object[fieldName][i] = currentObject[fieldName].find(entry => entry._id === object[fieldName][i]._id);
                }
            }
        } else if (!hasLinkedObjectData(object[fieldName])) {
            object[fieldName] = currentObject[fieldName];
        }
    }
}

function hasLinkedObjectData(fieldContent) {
    return Object.values(fieldContent).find(subfield => subfield._mask && subfield._objecttype);
}

async function getChangeMap(object, fieldConfiguration, values) {
    const changeMap = {};

    addPoolFieldToChangeMap(fieldConfiguration, values, changeMap);
    await addFieldsToChangeMap(object, fieldConfiguration, values, changeMap);
    await addTagsToChangeMap(object, fieldConfiguration, values, changeMap)

    return changeMap;
}

async function addFieldsToChangeMap(object, fieldConfiguration, values, changeMap) {
    if (!fieldConfiguration.fields) return;

    for (let field of fieldConfiguration.fields) {
        const wfsFieldName = field.wfs_field_name;
        const fylrFieldName = field.fylr_field_name;
        const fylrFunction = field.fylr_function;
        if (wfsFieldName && (fylrFieldName || fylrFunction)) {
            const fieldValue = fylrFieldName
                ? (await getFieldValues(object, values, fylrFieldName.split('.')))?.[0]
                : executeCustomFunction(object, values, fylrFunction);
            addToChangeMap(wfsFieldName, fieldValue, changeMap);
        }
    }
}

async function addTagsToChangeMap(object, fieldConfiguration, values, changeMap) {
    if (!fieldConfiguration.tags) return;

    for (let tagConfiguration of fieldConfiguration.tags) {
        const wfsFieldName = tagConfiguration.wfs_field_name;
        const wfsFieldValue = tagConfiguration.wfs_field_value;
        const tagsPath = tagConfiguration.fylr_tags_path?.length ? tagConfiguration.fylr_tags_path : '_tags';
        const tagId = tagConfiguration.fylr_tag_id;

        if (wfsFieldName && tagId) {
            const tags = (await getFieldValues(object, values, tagsPath.split('.')))[0];
            if (!tags) continue;
            const tag = tags.find(entry => entry._id === tagId);
            if (wfsFieldValue) {
                if (tag !== undefined) {
                    changeMap[wfsFieldName] = wfsFieldValue;
                } else if (changeMap[wfsFieldName] === undefined) {
                    changeMap[wfsFieldName] = null;
                }
            } else {
                changeMap[wfsFieldName] = tag !== undefined;
            }
        }
    }
}

async function getFieldValues(object, values, pathSegments) {
    const fieldName = pathSegments.shift();
    let field = object[fieldName];

    if (field === undefined || field === null) return [];

    if (!Array.isArray(field) && field._objecttype && field._mask && field[field._objecttype]?._id !== undefined) {
        field = await getLinkedObject(field, object, values);
    }

    if (pathSegments.length === 0) {
        return [field];
    } else if (Array.isArray(field)) {
        const fieldValues = [];
        for (let entry of field) {
            fieldValues.push(await getFieldValues(entry, values, pathSegments.slice()));
        }
        return fieldValues.filter(data => data !== undefined)
            .reduce((result, fieldValues) => result.concat(fieldValues), []);
    } else {
        return await getFieldValues(field, values, pathSegments);
    }
}

async function getLinkedObject(field, object, values) {
    const linkedObjectType = field._objecttype;
    const id = field[linkedObjectType]._id;

    const cachedObject = objectCache[linkedObjectType]?.[id];
    if (cachedObject) return cachedObject;

    const linkedObjectMask = getMask(object, values, linkedObjectType) ?? field._mask;
    const linkedObject = await fetchObject(linkedObjectType, linkedObjectMask, id);
    if (!linkedObject) {
        throwErrorToFrontend('Das Objekt ' + id + ' vom Typ ' + linkedObjectType + ' konnte nicht abgerufen werden.');
    }

    addToObjectCache(linkedObject);

    return linkedObject;
}

function getMask(object, values, linkedObjectType) {
    const maskConfiguration = getPluginConfiguration().masks?.find(maskConfiguration => {
        return maskConfiguration.object_type === linkedObjectType;
    });

    return maskConfiguration
        ? executeCustomFunction(object, values, maskConfiguration.mask_function)
        : undefined;
}

function addToObjectCache(object) {
    const objectType = object._objecttype;
    const id = object._id;

    if (!objectCache[objectType]) objectCache[objectType] = {};
    objectCache[objectType][id] = object;
}

async function fetchObject(objectType, mask, id) {
    const url = info.api_url + '/api/v1/db/' + objectType + '/' + mask + '/' + id + '?access_token=' + info.api_user_access_token;

    try {
        const response = await fetch(url, { method: 'GET' });
        if (!response.ok) throwErrorToFrontend('Objektabfrage fehlgeschlagen: ' + JSON.stringify(await response.json()));
        const result = await response.json();
        return result?.length
            ? getObjectData(result[0])
            : undefined;
    } catch (err) {
        throwErrorToFrontend('Objektabfrage fehlgeschlagen: ' + JSON.stringify(err));
    }
}

function addPoolFieldToChangeMap(fieldConfiguration, values, changeMap) {
    const targetFieldName = fieldConfiguration.wfs_pool_field;
    if (!targetFieldName) return;

    if (values.poolName) changeMap[targetFieldName] = values.poolName;
}

function addToChangeMap(wfsFieldName, fieldValue, changeMap) {
    if (!fieldValue) {
        if (changeMap[wfsFieldName] === undefined) changeMap[wfsFieldName] = null;
    } else if (typeof fieldValue === 'string') {
        setOrAdd(wfsFieldName, escapeSpecialCharacters(fieldValue), changeMap);
    } else if (typeof fieldValue === 'number') {
        setOrAdd(wfsFieldName, fieldValue, changeMap);
    }
}

function setOrAdd(wfsFieldName, value, changeMap) {
    if (changeMap[wfsFieldName] !== undefined && changeMap[wfsFieldName] !== null) {
        changeMap[wfsFieldName] = changeMap[wfsFieldName] + ' ' + value;
    } else {
        changeMap[wfsFieldName] = value;
    }
}

function escapeSpecialCharacters(fieldValue) {
    return fieldValue.replaceAll('&', '&amp;')
        .replaceAll('"', '&quot;')
        .replaceAll('\'', '&apos;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;');
}

async function performEditTransaction(geometryIds, requestXml, fieldConfiguration) {
    const result = await performTransaction(requestXml, fieldConfiguration.edit_wfs_url);

    if (!new RegExp('<wfs:totalUpdated>' + geometryIds.length + '<\/wfs:totalUpdated>').test(result)) {
        throwErrorToFrontend('Bei der Aktualisierung von Geometrie-Datensätzen mit den Geometrie-IDs ' + geometryIds.join() + ' ist ein Fehler aufgetreten: ' + result);
    }
}

async function performDeleteTransaction(geometryIds, fieldConfiguration) {
    const result = await performTransaction(
        getDeleteRequestXml(geometryIds, fieldConfiguration.edit_wfs_feature_type),
        fieldConfiguration.edit_wfs_url
    );

    if (!new RegExp('<wfs:totalDeleted>' + geometryIds.length + '<\/wfs:totalDeleted>').test(result)) {
        throwErrorToFrontend('Beim Löschen von Geometrie-Datensätzen mit den Geometrie-IDs ' + geometryIds.join() + ' ist ein Fehler aufgetreten: ' + result);
    }
}

async function performTransaction(requestXml, wfsUrl) {
    const transactionUrl = wfsUrl + '?service=WFS&version=1.1.0&request=Transaction';

    try {
        const response = await fetch(transactionUrl, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/xml',
                'Authorization': 'Basic ' + getAuthorizationString(getPluginConfiguration())
            },
            body: requestXml
        });
        return await response.text();
    } catch (err) {
        throwErrorToFrontend('Beim Zugriff auf den WFS-T ist ein Fehler aufgetreten: ' + err.toString());
    }    
}

function getEditRequestXml(geometryIds, changeMap, featureType) {
    return getTransactionXml(
        '<wfs:Update typeName="' + featureType + '">'
        + getPropertiesXml(changeMap)
        + getFilterXml(geometryIds)
        + '</wfs:Update>'
    );
}

function getMarkAsTemporaryRequestXml(geometryIds, propertyName, featureType) {
    return getTransactionXml(
        '<wfs:Update typeName="' + featureType + '">'
        + '<wfs:Property>'
        + '<wfs:Name>' + propertyName + '</wfs:Name>'
        + '<wfs:Value>true</wfs:Value>'
        + '</wfs:Property>'
        + getFilterXml(geometryIds)
        + '</wfs:Update>'
    );
}

function getMarkAsReplacedRequestXml(replacedGeometryId, newGeometryId, propertyName, featureType) {
    return getTransactionXml(
        '<wfs:Update typeName="' + featureType + '">'
        + '<wfs:Property>'
        + '<wfs:Name>' + propertyName + '</wfs:Name>'
        + '<wfs:Value>' + newGeometryId +  '</wfs:Value>'
        + '</wfs:Property>'
        + getFilterXml([replacedGeometryId])
        + '</wfs:Update>'
    );
}

function getDeleteRequestXml(geometryIds, featureType) {
    return getTransactionXml(
        '<wfs:Delete typeName="' + featureType + '">'
        + getFilterXml(geometryIds)
        + '</wfs:Delete>'
    );
}

function getTransactionXml(actionXml) {
    return '<?xml version="1.0" ?>'
    + '<wfs:Transaction '
    + 'version="1.1.0" '
    + 'service="WFS" '
    + 'xmlns:ogc="http://www.opengis.net/ogc" '
    + 'xmlns:wfs="http://www.opengis.net/wfs" '
    + 'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" '
    + 'xsi:schemaLocation="http://www.opengis.net/wfs">'
    + actionXml
    + '</wfs:Transaction>';
}

function getPropertiesXml(changeMap) {
    return Object.keys(changeMap).map(propertyName => {
        return '<wfs:Property>'
                + '<wfs:Name>' + propertyName + '</wfs:Name>'
                + (changeMap[propertyName] !== null ? ('<wfs:Value>' + changeMap[propertyName] + '</wfs:Value>') : '')
            + '</wfs:Property>';
    }).join('');
}

function getFilterXml(geometryIds) {
    return '<ogc:Filter>'
        + (geometryIds.length === 1
            ? getGeometryFilterXml(geometryIds[0])
            : '<ogc:Or>' + geometryIds.map(getGeometryFilterXml).join('') + '</ogc:Or>'
        )
        + '</ogc:Filter>';
}

function getGeometryFilterXml(geometryId) {
    const geometryIdPropertyName = getPluginConfiguration().wfs_geometry_id_field_name;

    return '<ogc:PropertyIsEqualTo>'
        + '<ogc:PropertyName>' + geometryIdPropertyName + '</ogc:PropertyName>'
        + '<ogc:Literal>' + geometryId + '</ogc:Literal>'
        + '</ogc:PropertyIsEqualTo>';
}

async function handleNewlyDrawnGeometries(rootObject, tagGroups, geometryIds, fieldConfiguration) {
    if (!geometryIds.newlyDrawn?.length) return false;

    const configuration = getPluginConfiguration();
    const wfsTemporaryGeometryFieldName = configuration.wfs_temporary_geometry_field_name;
    const temporaryGeometryTagId = configuration.temporary_geometry_tag_id;

    if (wfsTemporaryGeometryFieldName) {
        await markGeometriesAsTemporary(geometryIds.newlyDrawn, fieldConfiguration, wfsTemporaryGeometryFieldName);
    }
    if (temporaryGeometryTagId) setTag(rootObject, temporaryGeometryTagId, tagGroups);

    return true;
}

async function markGeometriesAsTemporary(geometryIds, fieldConfiguration, wfsTemporaryGeometryFieldName) {
    const requestXml = getMarkAsTemporaryRequestXml(geometryIds, wfsTemporaryGeometryFieldName, fieldConfiguration.edit_wfs_feature_type);
    await performEditTransaction(geometryIds, requestXml, fieldConfiguration);
}

function getAuthorizationString(configuration) {
    const username = configuration.geoserver_write_username;
    const password = configuration.geoserver_write_password;

    return btoa(username + ':' + password);
}

function setTag(rootObject, tagId, tagGroups) {
    const tagGroup = tagGroups.find(group => group._tags.find(entry => entry.tag._id === tagId));
    const tagsIdsToRemove = tagGroup.taggroup.type === 'choice'
        ? tagGroup._tags.map(entry => entry.tag._id)
        : [tagId];
    rootObject._tags = rootObject._tags.filter(tag => !tagsIdsToRemove.includes(tag._id))
        .concat([{ _id: tagId }]);
}

async function getTagGroups() {
    const url = info.api_url + '/api/v1/tags?access_token=' + info.api_user_access_token;

    try {
        const response = await fetch(url, { method: 'GET' });
        return await response.json();
    } catch (err) {
        throwErrorToFrontend('Die Abfrage der konfigurierten Tags ist fehlgeschlagen: ' + JSON.stringify(err));
    }
}

function throwErrorToFrontend(error, realm) {
    console.log(JSON.stringify({
        error: {
            code: 'error.nfisGeometry',
            statuscode: 400,
            realm: realm ?? 'api',
            error,
            parameters: {}
        }
    }));

    process.exit(0);
}
